import { CredentialsFailed, UsageInvalid } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { call as callHost, OriginUnreachable } from '@mechane/client';
import { OutputMode } from '@mechane/commands';
import { EXO_WAKE_LONG_GRANT_DAYS, findRoute, TokenPrefix } from '@mechane/protocol';
import { HttpHeader, ManagedSessionId, PrincipalId, RoutineId, WorkspaceId } from '@mechane/records';
import { Duration, Effect, Option, Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { lstat, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareWakeAuthorization, runWakeAuthorize } from '../src/runs/sessions/run-wake-authorize.ts';
import { writeWakeTargetFile } from '../src/runs/sessions/wake-target-file.ts';
import { decodeCommand } from '../src/settings/decode-command.ts';
import { programSettings } from '../src/settings/program-settings.ts';

const TEST_WAIT_SECONDS = 5;
const OWNER_FILE_MODE = 0o600;
const FILE_MODE_RANGE = 0o1000;

const GRANT_ID = '29a60cf5-004e-461c-9f94-473ee3cd6efb';
const COMMAND_DIGEST = 'sha256:434d938c9ef2a5e25542f3449947931e79b53c9331fbb95b1479b66aa96b043a';

function main(): void {
  const timeout = Duration.seconds(TEST_WAIT_SECONDS);
  const timeoutMs = Duration.toMillis(timeout);
  const isCredentialsFailure = Schema.is(CredentialsFailed);

  void test(
    'a session exception cannot reach an older Worker without a reviewed revision',
    { timeout: timeoutMs },
    async () => {
      const hold = { positionals: ['workspace', 'dispatch', 'hold'], output: OutputMode.Json };
      const exception = { 'allow-session': 'sesn_reconcile' };
      const unreviewed = decodeCommand({ ...hold, values: exception });

      await assert.rejects(Effect.runPromise(unreviewed), UsageInvalid);

      const emergency = decodeCommand({ ...hold, values: {} });
      const reviewed = decodeCommand({ ...hold, values: { ...exception, revision: '1' } });

      await Effect.runPromise(emergency);

      const allowed = await Effect.runPromise(reviewed);

      assert.deepEqual(allowed.input, { allowedSessionId: exception['allow-session'], revision: 1 });
    },
  );

  void test(
    'wake targets are private and preserve existing files and symlinks',
    { timeout: timeoutMs },
    async (context) => {
      const systemTemporary = tmpdir();
      const directory = await realpath(systemTemporary);
      const prefix = join(directory, 'mechane-wake-test-');
      const folder = await mkdtemp(prefix);

      context.after(() => rm(folder, { recursive: true }));

      const targetFile = join(folder, 'wake.json');
      const link = join(folder, 'linked.json');
      const workspaceId = WorkspaceId.make(crypto.randomUUID());
      const sessionId = ManagedSessionId.make('sesn_example');
      const secret = 'synthetic-wake';
      const credential = Redacted.make(secret);
      const commandDigest = Option.none<string>();
      const target = { targetFile, workspaceId, sessionId, credential, commandDigest };
      const contents = JSON.stringify({ workspaceId, sessionId, credential: secret });

      const create = writeWakeTargetFile(target);

      await Effect.runPromise(create);

      const file = await stat(targetFile);
      const original = await readFile(targetFile, 'utf8');

      assert.equal(file.mode % FILE_MODE_RANGE, OWNER_FILE_MODE);
      assert.equal(original, `${contents}\n`);

      await symlink(targetFile, link);

      const origin = new URL('http://127.0.0.1:1');
      const program = programSettings({ stamp: undefined, executablePath: 'mechane' });
      const apiKey = Option.none<Redacted.Redacted>();
      const selectedWorkspaceId = Option.some(workspaceId);
      const unexpectedCalls: Array<string> = [];

      const call: RunInput<'session wake-authorize'>['call'] = ({ name }) => {
        unexpectedCalls.push(name);

        return new OriginUnreachable({ url: origin, reason: 'Unexpected wake authorization request' });
      };

      const rejectsReplacements = Effect.fn('rejectsReplacements')(function* (): Effect.fn.Return<void, RunFailure> {
        for (const path of [targetFile, link]) {
          const write = writeWakeTargetFile({ ...target, targetFile: path });
          const failure = yield* write.pipe(Effect.catchTags({ CredentialsFailed: Effect.succeed }));

          const isWriteRefused = isCredentialsFailure(failure);

          assert.ok(isWriteRefused);

          assert.equal(failure.path, path);

          const expected = /Choose a new file with no symbolic links in its path/u;

          assert.match(failure.reason, expected);

          const authorization = runWakeAuthorize({
            call,
            origin,
            program,
            selectedWorkspaceId,
            credentials: { apiKey, configurationRoot: folder },
            input: { sessionId, targetFile: path },
          });

          const preflight = yield* authorization.pipe(Effect.catchTags({ CredentialsFailed: Effect.succeed }));

          const isPreflightRefused = isCredentialsFailure(preflight);

          assert.ok(isPreflightRefused);
          assert.equal(preflight.path, failure.path);
          assert.equal(preflight.reason, failure.reason);
        }
      });

      const rejections = rejectsReplacements();

      await Effect.runPromise(rejections);

      const preserved = await readFile(targetFile, 'utf8');
      const preservedLink = await lstat(link);

      assert.equal(preserved, original);

      const isSymlink = preservedLink.isSymbolicLink();

      assert.ok(isSymlink);
      assert.deepEqual(unexpectedCalls, []);
    },
  );

  void test(
    'an interrupted direct wake exports only the approved credential and reviewed command pin',
    { timeout: timeoutMs },
    async (context) => {
      const root = await realpath(tmpdir());
      const folder = await mkdtemp(join(root, 'mechane-direct-wake-'));

      context.after(() => rm(folder, { recursive: true }));

      const origin = new URL('http://127.0.0.1:1');
      const workspaceId = WorkspaceId.make(crypto.randomUUID());
      const sessionId = ManagedSessionId.make('sesn_import');
      const owner = PrincipalId.make(crypto.randomUUID());
      const token = Redacted.make('synthetic-owner');

      const targetFile = join(folder, 'wake.json');
      const directCommandFile = join(folder, 'command.json');
      const command = {
        agent_id: 'agent_import',
        grantee_principal_id: owner,
        variables: { SOURCE: 'fixture' },
        script: 'true',
        secrets: { TOKEN: 'fixture' },
      };
      const review = JSON.stringify(command);
      const term = { grant_days: EXO_WAKE_LONG_GRANT_DAYS, expires_at: '2099-01-01T00:00:00Z' };
      const host = { grantId: RoutineId.make(crypto.randomUUID()), pin: Option.none<string>() };
      const bearers = new Set<string>();

      context.mock.method(globalThis, 'fetch', async (address: URL, options: RequestInit) => {
        const request = new Request(address, options);
        const url = new URL(request.url);
        const route = findRoute({ method: request.method, pathname: url.pathname });

        assert.ok(Option.isSome(route));

        const authorization = request.headers.get(HttpHeader.Authorization);

        if (route.value.name === 'inspectExoWake') {
          assert.ok(authorization !== null && authorization.startsWith(`Bearer ${TokenPrefix.ExoWake}`));
          bearers.add(authorization);

          const pin = Option.getOrNull(host.pin);

          return Response.json({ ...term, grant_id: host.grantId, command_digest: pin, sealed_runs: false });
        }

        assert.ok(authorization === `Bearer ${Redacted.value(token)}`);

        if (route.value.name === 'installManagedWakeCommand') {
          assert.ok(Option.isNone(host.pin));
          host.pin = Option.some(`sha256:${'0'.repeat(64)}`);

          return Response.json(await request.json());
        }

        assert.ok(route.value.name === 'requestExoWake' || route.value.name === 'getExoWakeRequest');

        return Response.json({ ...term, request_id: GRANT_ID, agent_id: command.agent_id, status: 'approved' });
      });

      const selectedWorkspaceId = Option.some(workspaceId);
      const input: RunInput<'session wake-authorize'>['input'] = {
        sessionId,
        targetFile,
        directCommandFile,
        grantDays: EXO_WAKE_LONG_GRANT_DAYS,
      };
      const maxResponseBytes = Option.none();
      const call: RunInput<'session wake-authorize'>['call'] = (request) =>
        callHost({ ...request, origin, timeout, userAgent: 'fixture', maxResponseBytes });

      async function authorize(): Promise<CommandResult<'session wake-authorize'>> {
        const request = prepareWakeAuthorization({ origin, selectedWorkspaceId, input, call });
        const approval = await Effect.runPromise(request);
        const operation = approval.use({ workspaceId, token });

        return await Effect.runPromise(operation);
      }

      await writeFile(directCommandFile, review);
      await assert.rejects(authorize);
      assert.ok(Option.isNone(host.pin));

      host.grantId = RoutineId.make(GRANT_ID);
      await writeFile(directCommandFile, JSON.stringify({ ...command, script: 'false' }));
      await assert.rejects(authorize);
      assert.ok(Option.isNone(host.pin));

      await writeFile(directCommandFile, review);
      await assert.rejects(authorize);
      assert.ok(Option.isSome(host.pin));
      await assert.rejects(stat(targetFile));

      host.pin = Option.some(COMMAND_DIGEST);

      const result = await authorize();
      const text = await readFile(targetFile, 'utf8');
      const targetFields = Schema.Struct({
        workspaceId: WorkspaceId,
        sessionId: ManagedSessionId,
        credential: Schema.String,
        commandDigest: Schema.String,
      });
      const privateTarget = Schema.fromJsonString(targetFields);
      const target = Schema.decodeUnknownResult(privateTarget, { onExcessProperty: 'error' })(text);

      assert.ok(target._tag === 'Success');
      assert.equal(target.success.commandDigest, COMMAND_DIGEST);
      assert.ok(bearers.size === 1 && bearers.has(`Bearer ${target.success.credential}`));
      assert.ok(!JSON.stringify(result).includes(target.success.credential));
      await assert.rejects(stat(`${targetFile}.pending`));
    },
  );
}

main();
