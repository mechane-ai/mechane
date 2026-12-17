import { HttpMethod, HttpStatusCode, MachineId, RecordId } from '@mechane/records';
import { ArchiveMode, GUEST_VARIABLES, GuestScope, WorkspaceStep } from '@mechane/sandbox-wire';
import { Deferred, Duration, Effect, Fiber, FiberSet, Option, Schema } from 'effect';
import type { Scope } from 'effect';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { verifyPortableWorkspace, WorkspaceVerificationFailed } from '../src/archives/verify-portable-workspace.ts';
import type { ExecutionUnstarted, WorkspaceFailed } from '../src/errors.ts';
import { executionLedger } from '../src/executions/execution-ledger.ts';
import { GuestEnvironment } from '../src/schemas.ts';
import type { ExecutionLedger, ServedAnswer } from '../src/types.ts';
import { workspaceJournal } from '../src/workspace/workspace-journal.ts';

const TEST_LIMIT_SECONDS = 15;
const PROBE_MODE = 0o700;
const GZIP_TIMESTAMP_OFFSET = 4;

function digest(contents: string | Buffer): string {
  return createHash('sha256').update(contents).digest('hex');
}

function message(method: HttpMethod, body: string): IncomingMessage {
  const socket = new Socket();
  const request = new IncomingMessage(socket);

  request.method = method;
  request.push(Buffer.from(body));
  request.complete = true;
  request.push(null);

  return request;
}

type GuestFixture = {
  readonly send: (
    step: WorkspaceStep,
    request: IncomingMessage,
    part?: number,
  ) => Effect.Effect<ServedAnswer, WorkspaceFailed>;
  readonly ledger: ExecutionLedger;
};

type GuestCheck = (fixture: GuestFixture) => Effect.Effect<void, WorkspaceFailed | ServedAnswer>;

async function guestWorkspace(context: TestContext, check: GuestCheck): Promise<void> {
  const prefix = join(tmpdir(), 'guest-restore-');
  const folder = await mkdtemp(prefix);

  context.after(() => rm(folder, { recursive: true, force: true }));

  const machineId = MachineId.make(crypto.randomUUID());

  const environment = await Schema.decodeUnknownPromise(GuestEnvironment)({
    [GUEST_VARIABLES.machineId]: machineId,
    [GUEST_VARIABLES.scope]: GuestScope.Process,
    PATH: '/usr/bin:/bin',
  });

  const home = join(folder, 'home');
  const settings = { ...environment, home, scratchDirectory: folder, toolCacheDirectory: folder, toolTarget: 'test' };

  const run = Effect.fn('runGuestCheck')(function* (): Effect.fn.Return<
    void,
    WorkspaceFailed | ServedAnswer,
    Scope.Scope
  > {
    const fibers = yield* FiberSet.make<void, ExecutionUnstarted>();
    const ledger = executionLedger({ settings, fibers });
    const generation = RecordId.make(crypto.randomUUID());
    const archiveMode = ArchiveMode.Snapshot;
    const incremental = Option.none();

    const journal = workspaceJournal({
      settings,
      folder: settings.scratchDirectory,
      fibers,
      ledger,
      ownedProcessGroups: () => [],
      isBusy: () => false,
      onRestorePhase: () => {},
    });

    const send: GuestFixture['send'] = (step, request, part = 0) =>
      journal.answer({ generation, archiveMode, request, part, step, incremental });

    yield* check({ send, ledger });
  }, Effect.scoped);

  await mkdir(home);
  await Effect.runPromise(run(), { signal: context.signal });
}

function main(): void {
  const limit = Duration.seconds(TEST_LIMIT_SECONDS);
  const timeout = Duration.toMillis(limit);

  void test(
    'a lost restore acknowledgement can replay only the original bytes',
    { timeout: 15000 },
    async (context) => {
      const replayPart = Effect.fn('replayPart')(function* ({
        send,
        ledger,
      }: GuestFixture): Effect.fn.Return<void, WorkspaceFailed | ServedAnswer> {
        yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'saved'));

        const replay = yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'saved'));

        assert.equal(replay.status, HttpStatusCode.Ok);
        yield* Effect.flip(send(WorkspaceStep.Part, message(HttpMethod.Put, 'other')));

        const received = yield* send(WorkspaceStep.Part, message(HttpMethod.Get, ''));

        assert.deepEqual(received.body, new Uint8Array(Buffer.from('saved')));

        const released = yield* send(WorkspaceStep.Release, message(HttpMethod.Delete, ''));

        assert.equal(released.status, HttpStatusCode.Ok);
        yield* Effect.flip(send(WorkspaceStep.Part, message(HttpMethod.Put, 'saved')));
        yield* Effect.flip(send(WorkspaceStep.Restore, message(HttpMethod.Put, '{}')));
        assert.equal(ledger.isFrozen(), false);
      });

      await guestWorkspace(context, replayPart);
    },
  );

  void test('a disconnected restore PUT cannot hold its part or generation', { timeout: 15000 }, async (context) => {
    const dropped = new IncomingMessage(new Socket());
    const closed = once(dropped, 'close');

    dropped.method = HttpMethod.Put;
    dropped.destroy();
    await closed;

    const retry = Effect.fn('retryDisconnectedPart')(function* ({
      send,
    }: GuestFixture): Effect.fn.Return<void, WorkspaceFailed | ServedAnswer> {
      yield* Effect.flip(send(WorkspaceStep.Part, dropped));

      const replay = yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'saved'));
      const release = yield* send(WorkspaceStep.Release, message(HttpMethod.Delete, ''));

      assert.equal(replay.status, HttpStatusCode.Ok);
      assert.equal(release.status, HttpStatusCode.Ok);
    });

    await guestWorkspace(context, retry);
  });

  void test(
    'an unfinished restore part blocks activation and release but not its siblings',
    { timeout: 15000 },
    async (context) => {
      const overlapParts = Effect.fn('overlapParts')(function* ({
        send,
        ledger,
      }: GuestFixture): Effect.fn.Return<void, WorkspaceFailed> {
        const pending = new IncomingMessage(new Socket());
        const reading = Deferred.makeUnsafe<void>();

        pending.method = HttpMethod.Put;
        pending.once('resume', () => Deferred.doneUnsafe(reading, Effect.void));

        const first = yield* Effect.forkChild(send(WorkspaceStep.Part, pending));

        yield* Deferred.await(reading);

        const sibling = yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'next'), 1);
        const duplicate = yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'first'));
        const release = yield* send(WorkspaceStep.Release, message(HttpMethod.Delete, ''));
        const restore = yield* send(WorkspaceStep.Restore, message(HttpMethod.Put, '{}'));

        assert.equal(sibling.status, HttpStatusCode.Ok);
        assert.equal(duplicate.status, HttpStatusCode.NoContent);
        assert.equal(release.status, HttpStatusCode.NoContent);
        assert.equal(restore.status, HttpStatusCode.NoContent);
        assert.equal(ledger.isFrozen(), true);

        pending.push(Buffer.from('first'));
        pending.complete = true;
        pending.push(null);

        yield* Fiber.join(first);

        const replay = yield* send(WorkspaceStep.Part, message(HttpMethod.Put, 'first'));

        assert.equal(replay.status, HttpStatusCode.Ok);
      });

      await guestWorkspace(context, overlapParts);
    },
  );

  void test(
    'offline restore requires pinned archive bytes and a regular file inside the restored copy',
    { timeout: 15000 },
    async (context) => {
      const temporary = tmpdir();
      const base = await realpath(temporary);
      const prefix = join(base, 'portable-restore-');
      const root = await mkdtemp(prefix);

      context.after(() => rm(root, { recursive: true, force: true }));

      const generation = RecordId.make(crypto.randomUUID());
      const directory = join(root, generation);
      const home = join(root, 'home');
      const part = join(directory, '000000');
      const manifestPath = join(directory, 'manifest.json');
      const probe = join(home, 'probe');
      const outside = join(home, 'outside');
      const contents = 'private probe';
      const expected = digest(contents);

      await mkdir(directory);
      await mkdir(home);
      await writeFile(probe, contents, { mode: PROBE_MODE });
      await symlink(probe, outside);

      const body = execFileSync('tar', ['-czf', '-', '-C', home, '.'], { env: { PATH: '/usr/bin:/bin' }, timeout });
      const archive = { bytes: body.length, parts: 1, sha256: digest(body) };
      const manifest = JSON.stringify({ generation, parent: null, archive });

      await writeFile(manifestPath, manifest);
      await writeFile(part, body);

      const pin = digest(manifest);
      const verify = verifyPortableWorkspace({ root, args: [generation, pin, 'probe', expected] });
      const link = verifyPortableWorkspace({ root, args: [generation, pin, 'outside', expected] });
      const wrongFile = verifyPortableWorkspace({ root, args: [generation, pin, 'probe', archive.sha256] });
      const unpinned = verifyPortableWorkspace({ root, args: [generation, archive.sha256] });
      const restored = await Effect.runPromise(verify);

      assert.deepEqual(restored.verifiedFile, { bytes: contents.length, mode: '0700' });
      await assert.rejects(Effect.runPromise(link), WorkspaceVerificationFailed);
      await assert.rejects(Effect.runPromise(wrongFile), WorkspaceVerificationFailed);
      await assert.rejects(Effect.runPromise(unpinned), WorkspaceVerificationFailed);

      // Changing gzip's timestamp leaves the restored bytes identical but breaks the archive commitment.
      body.writeUInt32LE(1, GZIP_TIMESTAMP_OFFSET);
      await writeFile(part, body);
      await assert.rejects(Effect.runPromise(verify), WorkspaceVerificationFailed);

      const truncated = gzipSync('not tar');
      const segment = { bytes: truncated.length, parts: 1, sha256: digest(truncated) };
      const incomplete = JSON.stringify({ generation, parent: null, archive: segment });
      const commitment = digest(incomplete);
      const check = verifyPortableWorkspace({ root, args: [generation, commitment] });

      await writeFile(manifestPath, incomplete);
      await writeFile(part, truncated);
      await assert.rejects(Effect.runPromise(check), WorkspaceVerificationFailed);
    },
  );
}

main();
