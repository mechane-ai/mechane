import { CredentialsFailed } from '@mechane/cli-kernel';
import type { RunFailure, RunInput } from '@mechane/cli-kernel';
import { OriginUnreachable } from '@mechane/client';
import { ManagedSessionId, WorkspaceId } from '@mechane/records';
import { Duration, Effect, Option, Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { lstat, mkdtemp, readFile, realpath, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runWakeAuthorize } from '../src/runs/sessions/run-wake-authorize.ts';
import { writeWakeTargetFile } from '../src/runs/sessions/wake-target-file.ts';
import { programSettings } from '../src/settings/program-settings.ts';

const TEST_WAIT_SECONDS = 5;
const OWNER_FILE_MODE = 0o600;
const FILE_MODE_RANGE = 0o1000;

async function main(): Promise<void> {
  const timeout = Duration.seconds(TEST_WAIT_SECONDS);
  const timeoutMs = Duration.toMillis(timeout);
  const isCredentialsFailure = Schema.is(CredentialsFailed);

  await test(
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
      const target = { targetFile, workspaceId, sessionId, credential };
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
}

await main();
