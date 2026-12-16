import {
  computeRuntimeDigest,
  ManagedStoreError,
  RequestedEnvironmentRuntime,
  resolveEnvironmentRuntime,
} from '@mechane/control-store';
import type { ControlStore, InstallationRuntimeDefaults, ManagedScope } from '@mechane/control-store';
import { InstalledProgressStatus, Readiness } from '@mechane/protocol';
import { HttpMethod, HttpStatusCode, SHA256_DIGEST_PATTERN } from '@mechane/records';
import { Result, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleEnvironmentOperation, handleManagedEnvironmentKeys } from '../src/managed/environment-routes.ts';

const TEST_TIMEOUT_MS = 5000;
const HEX_LENGTH = 64;
const REVISION_HEX_LENGTH = 40;
const STORAGE_REVISION = 31;
const CURRENT_DIGEST = `sha256:${'a'.repeat(HEX_LENGTH)}`;
const PREVIOUS_DIGEST = `sha256:${'b'.repeat(HEX_LENGTH)}`;
const UNATTESTED_DIGEST = `sha256:${'c'.repeat(HEX_LENGTH)}`;
const SHA256_ONE = '1'.repeat(HEX_LENGTH);
const SHA256_TWO = '2'.repeat(HEX_LENGTH);

function parseRequestedRuntime(input: unknown): typeof RequestedEnvironmentRuntime.Type {
  return Result.getOrThrow(Schema.decodeUnknownResult(RequestedEnvironmentRuntime)(input));
}

const baseDefaults = {
  guestImageDigest: CURRENT_DIGEST,
  additionalTools: [],
  webAccess: 'packages',
  additionalHosts: ['default.example.org'],
} as const satisfies InstallationRuntimeDefaults;

const toolAlpha = {
  name: 'alpha',
  version: '1.0.0',
  version_output: 'alpha 1.0.0',
  targets: {
    'linux-x64': { url: 'https://tools.example.invalid/alpha.tar.xz', sha256: SHA256_ONE, executable: 'alpha' },
  },
} as const;

const toolBeta = {
  name: 'beta',
  version: '2.0.0',
  version_output: 'beta 2.0.0',
  targets: {
    'linux-x64': { url: 'https://tools.example.invalid/beta.tar.xz', sha256: SHA256_TWO, executable: 'beta' },
  },
} as const;

type EnvironmentRouteConfiguration = Parameters<typeof handleEnvironmentOperation>[0]['configuration'];
type EnvironmentRouteStore = Parameters<
  typeof handleEnvironmentOperation
>[0]['store']['managed']['worker']['environments'];
type EnvironmentKeyRouteStore = Parameters<
  typeof handleManagedEnvironmentKeys
>[0]['store']['managed']['worker']['environments'];
type RevokeKeyInput = Parameters<ControlStore['managed']['worker']['environments']['revokeKey']>[0];

function runtimeConfigurationFixture(): EnvironmentRouteConfiguration {
  return {
    sandbox: {
      guestImageDigest: CURRENT_DIGEST,
      additionalTools: [],
      webAccess: 'packages',
      additionalHosts: ['docs.example.org'],
    },
  };
}

void test(
  'immutable runtime resolution freezes defaults, canonicalizes digest, allows rollback, and blocks escalation or unattested images',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const requestedA = parseRequestedRuntime({
      mode: 'installed',
      additional_tools: [toolBeta, toolAlpha],
      networking: { additional_hosts: ['zeta.example.org', 'alpha.example.org', 'zeta.example.org'] },
    });

    const requestedB = parseRequestedRuntime({
      mode: 'installed',
      image_digest: CURRENT_DIGEST,
      additional_tools: [toolAlpha, toolBeta],
      networking: { web_access: 'packages', additional_hosts: ['alpha.example.org', 'zeta.example.org'] },
    });

    const resolvedA = await resolveEnvironmentRuntime({
      requested: requestedA,
      defaults: baseDefaults,
      isAttestedImageDigest: async () => false,
    });

    const resolvedB = await resolveEnvironmentRuntime({
      requested: requestedB,
      defaults: baseDefaults,
      isAttestedImageDigest: async () => false,
    });

    assert.match(resolvedA.digest, SHA256_DIGEST_PATTERN);
    assert.equal(resolvedA.digest, resolvedB.digest);
    assert.equal(resolvedA.spec.image_digest, CURRENT_DIGEST);
    assert.deepEqual(resolvedA.spec.networking, {
      web_access: 'packages',
      additional_hosts: ['alpha.example.org', 'zeta.example.org'],
    });
    assert.deepEqual(
      resolvedA.spec.additional_tools.map((tool) => tool.name),
      ['alpha', 'beta'],
    );
    assert.equal(computeRuntimeDigest({ spec: resolvedA.spec }), resolvedA.digest);

    const rollback = await resolveEnvironmentRuntime({
      requested: parseRequestedRuntime({ mode: 'installed', image_digest: PREVIOUS_DIGEST }),
      defaults: baseDefaults,
      isAttestedImageDigest: async (digest) => digest === PREVIOUS_DIGEST,
    });

    assert.equal(rollback.spec.image_digest, PREVIOUS_DIGEST);
    assert.notEqual(rollback.digest, resolvedA.digest);

    await assert.rejects(
      resolveEnvironmentRuntime({
        requested: parseRequestedRuntime({ mode: 'installed', networking: { web_access: 'public' } }),
        defaults: baseDefaults,
        isAttestedImageDigest: async () => false,
      }),
      (error: unknown) => error instanceof ManagedStoreError && error.status === HttpStatusCode.BadRequest,
    );

    await assert.rejects(
      resolveEnvironmentRuntime({
        requested: parseRequestedRuntime({ mode: 'installed', image_digest: UNATTESTED_DIGEST }),
        defaults: baseDefaults,
        isAttestedImageDigest: async () => false,
      }),
      (error: unknown) => error instanceof ManagedStoreError && error.status === HttpStatusCode.BadRequest,
    );
  },
);

void test(
  'Readiness preserves the guest digest and exposes a stalled scheduler to public probes',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const encodedWithDigest = Schema.encodeSync(Readiness)({
      release: '0.33.131',
      runtimeRevision: 'a'.repeat(REVISION_HEX_LENGTH),
      storageRevision: STORAGE_REVISION,
      guestImageDigest: CURRENT_DIGEST,
      installedProgress: InstalledProgressStatus.StalledRunnable,
    });

    assert.equal(encodedWithDigest.guest_image_digest, CURRENT_DIGEST);
    assert.equal(encodedWithDigest.installed_progress, 'stalled_runnable');

    const encodedWithoutDigest = Schema.encodeSync(Readiness)({
      release: '0.33.131',
      runtimeRevision: 'a'.repeat(REVISION_HEX_LENGTH),
      storageRevision: STORAGE_REVISION,
    });

    assert.equal('guest_image_digest' in encodedWithoutDigest, false);
  },
);

void test(
  'environment routes pass installation defaults and surface 409 conflicts on immutable config updates and installed key issuance',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const configuration = runtimeConfigurationFixture();
    const capturedDefaults: Array<InstallationRuntimeDefaults | undefined> = [];
    const scope: ManagedScope = { workspaceId: 'ws_1', principalId: 'princ_1', isAdmin: true };
    const timestamp = '2026-12-10T00:00:00.000Z';

    const baseRecord = {
      id: 'env_pinned',
      name: 'pinned',
      description: null,
      metadata: {},
      created_at: timestamp,
      updated_at: timestamp,
      archived_at: null,
      type: 'environment',
      config: { type: 'self_hosted' },
      scope: 'organization',
    };

    const environments: EnvironmentRouteStore & EnvironmentKeyRouteStore = {
      create: async (input) => {
        capturedDefaults.push(input.installationDefaults);

        return baseRecord;
      },
      list: async () => ({ data: [baseRecord], next_page: null }),
      get: async () => baseRecord,
      update: async ({ body }) => {
        if (typeof body === 'object' && body !== null && 'config' in body) {
          throw new ManagedStoreError(
            HttpStatusCode.Conflict,
            'Immutable environment configuration cannot be updated.',
          );
        }

        return { ...baseRecord, description: 'updated' };
      },
      issueKey: async () => {
        throw new ManagedStoreError(HttpStatusCode.Conflict, 'The installation manages workers for this environment.');
      },
      revokeKey: async (input: RevokeKeyInput) => ({ id: input.keyId, type: 'environment_key_revoked' }),
      archive: async () => ({ ...baseRecord, archived_at: timestamp }),
      remove: async () => ({ id: 'env_pinned', type: 'environment_deleted' }),
    };

    const store = { managed: { worker: { environments } } };
    const requestBase = { scope, store, configuration, params: { environment_id: 'env_pinned' }, query: {} };

    await handleEnvironmentOperation({
      ...requestBase,
      operation: 'beta_create_environment_v1_environments_post',
      body: { name: 'pinned', config: { type: 'self_hosted', runtime: { mode: 'installed' } } },
    });

    assert.deepEqual(capturedDefaults, [
      {
        guestImageDigest: CURRENT_DIGEST,
        additionalTools: [],
        webAccess: 'packages',
        additionalHosts: ['docs.example.org'],
      },
    ]);

    await assert.rejects(
      handleEnvironmentOperation({
        ...requestBase,
        operation: 'beta_update_environment_v1_environments__environment_id__post',
        body: { config: { type: 'self_hosted' } },
      }),
      (error: unknown) => error instanceof ManagedStoreError && error.status === HttpStatusCode.Conflict,
    );

    const updated = await handleEnvironmentOperation({
      ...requestBase,
      operation: 'beta_update_environment_v1_environments__environment_id__post',
      body: { description: 'updated' },
    });

    assert.deepEqual(updated, { ...baseRecord, description: 'updated' });

    await assert.rejects(
      handleManagedEnvironmentKeys({
        request: new Request('https://mechane.example.invalid/internal/managed/environments/env_pinned/keys', {
          method: HttpMethod.Post,
        }),
        store,
        peerAddress: null,
        authenticate: async () => scope,
      }),
      (error: unknown) => error instanceof ManagedStoreError && error.status === HttpStatusCode.Conflict,
    );

    const archived = await handleEnvironmentOperation({
      ...requestBase,
      operation: 'beta_archive_environment_v1_environments__environment_id__archive_post',
      body: {},
    });

    assert.deepEqual(archived, { ...baseRecord, archived_at: timestamp });

    const deleted = await handleEnvironmentOperation({
      ...requestBase,
      operation: 'beta_delete_environment_v1_environments__environment_id__delete',
      body: {},
    });

    assert.deepEqual(deleted, { id: 'env_pinned', type: 'environment_deleted' });
  },
);
