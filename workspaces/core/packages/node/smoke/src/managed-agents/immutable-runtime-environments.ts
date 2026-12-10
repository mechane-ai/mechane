import { HttpHeader, HttpMethod, HttpStatusCode, MediaType, SHA256_DIGEST_PATTERN } from '@mechane/records';
import type { LocalStack } from '@mechane/stack';
import {
  closeInstalledContext,
  createAccount,
  createManagedContext,
  requireFixtures,
  runInstalledBash,
} from '@mechane/testing';
import type { ScenarioInput } from '@mechane/testing';
import { Schema } from 'effect';
import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

const MANAGED_VERSION = '2026-10-21';
const MANAGED_BETA = 'managed-agents-2026-04-01';
const EXECUTABLE_MODE = 0o755;
const HEX_LENGTH = 64;
const UNATTESTED_IMAGE_DIGEST = `sha256:${'d'.repeat(HEX_LENGTH)}`;

const EnvironmentRuntimeResponse = Schema.Struct({
  id: Schema.String,
  description: Schema.NullOr(Schema.String),
  archived_at: Schema.NullOr(Schema.String),
  config: Schema.Struct({
    type: Schema.Literal('self_hosted'),
    runtime: Schema.Struct({
      mode: Schema.Literal('installed'),
      immutable: Schema.Literal(true),
      digest: Schema.String,
      image_digest: Schema.NullOr(Schema.String),
      additional_tools: Schema.Array(Schema.Unknown),
      networking: Schema.Struct({
        web_access: Schema.Literals(['packages', 'public']),
        additional_hosts: Schema.Array(Schema.String),
      }),
    }),
  }),
});

type EnvironmentRuntimeResponse = typeof EnvironmentRuntimeResponse.Type;

type PinnedToolFixture = { readonly manifest: Readonly<Record<string, unknown>>; readonly close: () => Promise<void> };

async function createPinnedToolFixture({
  stack,
  directory,
  version,
}: {
  readonly stack: LocalStack;
  readonly directory: string;
  readonly version: string;
}): Promise<PinnedToolFixture> {
  const toolName = 'pincheck';
  const versionOutput = `${toolName} ${version}`;
  const scriptPath = join(directory, `${toolName}-${version}`);
  const archivePath = join(directory, `${toolName}-${version}.tar.xz`);
  const script = `#!/bin/sh\nprintf '%s\\n' '${versionOutput}'\n`;

  await writeFile(scriptPath, script, 'utf8');
  await chmod(scriptPath, EXECUTABLE_MODE);

  await execFile('tar', ['-C', directory, '-cJf', archivePath, `${toolName}-${version}`]);

  const archiveBytes = new Uint8Array(await readFile(archivePath));
  const sha256 = createHash('sha256').update(archiveBytes).digest('hex');

  const fixture = stack.registerGuestFixture(async (request) => {
    const headers = {
      [HttpHeader.ContentType]: MediaType.OctetStream,
      [HttpHeader.ContentLength]: String(archiveBytes.byteLength),
    };

    if (request.method === HttpMethod.Head) {
      return new Response(null, { status: HttpStatusCode.Ok, headers });
    }

    return new Response(archiveBytes, { status: HttpStatusCode.Ok, headers });
  });

  const archiveEntry = { url: fixture.url.toString(), sha256, executable: `${toolName}-${version}` };

  return {
    manifest: {
      name: toolName,
      version,
      version_output: versionOutput,
      targets: { 'linux-arm64': archiveEntry, 'linux-x64': archiveEntry },
    },
    close: fixture.close,
  };
}

async function managedJsonRequest({
  origin,
  token,
  method,
  path,
  body,
}: {
  readonly origin: URL;
  readonly token: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly body?: unknown;
}): Promise<Response> {
  const headers: Record<string, string> = {
    [HttpHeader.ApiKey]: token,
    [HttpHeader.AnthropicVersion]: MANAGED_VERSION,
    [HttpHeader.AnthropicBeta]: MANAGED_BETA,
  };

  let payload: string | undefined;

  if (body !== undefined) {
    headers[HttpHeader.ContentType] = MediaType.Json;
    payload = JSON.stringify(body);
  }

  return await fetch(new URL(path, origin), { method, headers, ...(payload !== undefined && { body: payload }) });
}

/**
 * Proves immutable installed environments enforce config freeze, ceiling/attestation checks, and distinct pinned tool
 * runtimes.
 */
export async function immutableRuntimeEnvironments({ stack }: ScenarioInput): Promise<void> {
  const { github } = requireFixtures(stack);
  const marker = randomUUID();
  const account = await createAccount({ stack, login: github.users.owner.login });
  const workspaceDir = await mkdtemp(join(tmpdir(), `mechane-immutable-${marker}-`));
  const fixtures: Array<PinnedToolFixture> = [];
  const failures: Array<unknown> = [];
  const createdIds: Array<string> = [];

  try {
    const toolV1 = await createPinnedToolFixture({ stack, directory: workspaceDir, version: '1.0.0' });
    fixtures.push(toolV1);

    const toolV2 = await createPinnedToolFixture({ stack, directory: workspaceDir, version: '2.0.0' });
    fixtures.push(toolV2);

    const createV1 = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: '/v1/environments',
      body: {
        name: `immutable-v1-${marker}`,
        config: {
          type: 'self_hosted',
          runtime: {
            mode: 'installed',
            additional_tools: [toolV1.manifest],
            networking: { web_access: 'packages', additional_hosts: [] },
          },
        },
      },
    });

    assert.equal(createV1.status, HttpStatusCode.Ok);
    const envV1 = Schema.decodeUnknownSync(EnvironmentRuntimeResponse)(await createV1.json());
    createdIds.push(envV1.id);

    const createV2 = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: '/v1/environments',
      body: {
        name: `immutable-v2-${marker}`,
        config: {
          type: 'self_hosted',
          runtime: {
            mode: 'installed',
            additional_tools: [toolV2.manifest],
            networking: { web_access: 'packages', additional_hosts: [] },
          },
        },
      },
    });

    assert.equal(createV2.status, HttpStatusCode.Ok);
    const envV2 = Schema.decodeUnknownSync(EnvironmentRuntimeResponse)(await createV2.json());
    createdIds.push(envV2.id);

    assert.match(envV1.config.runtime.digest, SHA256_DIGEST_PATTERN);
    assert.match(envV2.config.runtime.digest, SHA256_DIGEST_PATTERN);
    assert.notEqual(envV1.config.runtime.digest, envV2.config.runtime.digest);

    // Reject config mutation on immutable environments with 409 Conflict.
    const mutateConfig = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: `/v1/environments/${envV1.id}`,
      body: { config: { type: 'self_hosted' } },
    });

    assert.equal(mutateConfig.status, HttpStatusCode.Conflict);

    // Allow non-config metadata/description updates.
    const mutateDescription = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: `/v1/environments/${envV1.id}`,
      body: { description: `pinned-${marker}` },
    });

    assert.equal(mutateDescription.status, HttpStatusCode.Ok);
    const updatedV1 = Schema.decodeUnknownSync(EnvironmentRuntimeResponse)(await mutateDescription.json());

    assert.equal(updatedV1.description, `pinned-${marker}`);

    // Reject web_access escalation above installation ceiling (packages) with 400.
    const escalated = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: '/v1/environments',
      body: {
        name: `escalated-${marker}`,
        config: { type: 'self_hosted', runtime: { mode: 'installed', networking: { web_access: 'public' } } },
      },
    });

    assert.equal(escalated.status, HttpStatusCode.BadRequest);

    // Reject unattested image_digest with 400.
    const unattested = await managedJsonRequest({
      origin: stack.origin,
      token: account.token,
      method: HttpMethod.Post,
      path: '/v1/environments',
      body: {
        name: `unattested-${marker}`,
        config: { type: 'self_hosted', runtime: { mode: 'installed', image_digest: UNATTESTED_IMAGE_DIGEST } },
      },
    });

    assert.equal(unattested.status, HttpStatusCode.BadRequest);

    // Reject external worker key issuance for installed environments with 409.
    const issueKey = await fetch(new URL(`/internal/managed/environments/${envV1.id}/keys`, stack.origin), {
      method: HttpMethod.Post,
      headers: { [HttpHeader.ApiKey]: account.token },
    });

    assert.equal(issueKey.status, HttpStatusCode.Conflict);

    // Boot real containers for both pinned environments and verify tool version + $MECHANE_RUNTIME_DIGEST.
    for (const [label, environment, expectedVersion] of [
      ['v1', envV1, 'pincheck 1.0.0'],
      ['v2', envV2, 'pincheck 2.0.0'],
    ] as const) {
      const context = await createManagedContext({
        stack,
        name: `${marker}-${label}`,
        account,
        environmentId: environment.id,
        agent: {
          tools: [{ type: 'agent_toolset_20260401', default_config: { permission_policy: { type: 'always_allow' } } }],
        },
      });

      try {
        const output = await runInstalledBash(context, {
          command: 'pincheck --version && printf "DIGEST=%s\\n" "$MECHANE_RUNTIME_DIGEST"',
        });

        assert.ok(output.includes(expectedVersion), `Expected ${expectedVersion} in output: ${output}`);
        assert.ok(
          output.includes(`DIGEST=${environment.config.runtime.digest}`),
          `Expected DIGEST=${environment.config.runtime.digest} in output: ${output}`,
        );
      } finally {
        await closeInstalledContext(context).catch((error: unknown) => failures.push(error));
      }
    }

    // Archive and delete both immutable environments.
    for (const environmentId of createdIds) {
      const archived = await managedJsonRequest({
        origin: stack.origin,
        token: account.token,
        method: HttpMethod.Post,
        path: `/v1/environments/${environmentId}/archive`,
      });

      assert.equal(archived.status, HttpStatusCode.Ok);

      const deleted = await managedJsonRequest({
        origin: stack.origin,
        token: account.token,
        method: HttpMethod.Delete,
        path: `/v1/environments/${environmentId}`,
      });

      assert.equal(deleted.status, HttpStatusCode.Ok);
    }
  } catch (error) {
    failures.push(error);
    await stack.captureFailure(marker).catch(() => undefined);
  } finally {
    for (const fixture of fixtures) {
      await fixture.close().catch((error: unknown) => failures.push(error));
    }

    await rm(workspaceDir, { recursive: true, force: true }).catch((error: unknown) => failures.push(error));
  }

  if (failures.length > 0) {
    throw new AggregateError(failures, `Immutable runtime environments scenario ${marker} failed`, {
      cause: failures[0],
    });
  }
}
