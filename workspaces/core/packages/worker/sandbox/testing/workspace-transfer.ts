import { HttpHeader, HttpMethod, HttpStatusCode, MachineId, RecordId, SandboxOperationId } from '@mechane/records';
import { FileCheckpointPurpose } from '@mechane/sandbox-store';
import {
  CheckpointFailureClass,
  GuestWorkspaceFailure,
  guestWorkspacePath,
  SANDBOX_ARCHIVE_PART_BYTES,
  SandboxRecoveryAction,
  SandboxStopPhase,
  StartupFailure,
  StartupPhase,
  WORKSPACE_ARCHIVE_MAX_BYTES,
  WORKSPACE_MAX_BYTES,
  WorkspaceRestoreSource,
  WorkspaceStep,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import type { GuestStatus } from '@mechane/sandbox-wire';
import { DateTime, Duration, Option, Schema } from 'effect';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { advanceCheckpoint } from '../src/checkpoints/advance-checkpoint.ts';
import { archiveCheckpoint } from '../src/checkpoints/archive-checkpoint.ts';
import { runRecoveryCheckpoint } from '../src/checkpoints/run-recovery-checkpoint.ts';
import { uploadCheckpointPart } from '../src/checkpoints/upload-checkpoint-part.ts';
import { WORKSPACE_OPERATION_TIMEOUT, WORKSPACE_RESTORE_CONCURRENT_PARTS } from '../src/constants.ts';
import { installedWorkspaceEvidence } from '../src/inspection/installed-workspace.ts';
import { awaitHealth } from '../src/machines/await-health.ts';
import { archiveCapture } from '../src/output/archive-capture.ts';
import type { GuestConnection, GuestTransport, MachineProvider } from '../src/types.ts';
import { advanceWorkspace } from '../src/workspace/advance-workspace.ts';
import { observeWorkspaceTransfer } from '../src/workspace/observe-workspace-transfer.ts';
import { activateSnapshot } from '../src/workspace/snapshots/activate-snapshot.ts';
import { workspacePartKey } from '../src/workspace/workspace-part-key.ts';
import { workspaceRequest } from '../src/workspace/workspace-request.ts';
import { sqliteStore } from './store/sqlite-store.ts';

const machineId = MachineId.make('149414e8-3722-41df-ad64-4a5f584225c3');
const generation = RecordId.make('46c5b3bd-1cab-4350-a020-6a393a8ac3c7');
const PART_INDEX = 7;
const PRIVATE_TEXT = 'fixture-private-command-output-and-credential';
const RAY = '0123456789abcdef-SJC';
const FAILURE_REASON = String(new Error(PRIVATE_TEXT));

const identity = { machineId, generation, step: WorkspaceStep.Part, part: Option.some(PART_INDEX) } as const;

const request = {
  ...identity,
  lease: Option.none<number>(),
  init: { method: HttpMethod.Put, body: PRIVATE_TEXT, headers: { [HttpHeader.Authorization]: PRIVATE_TEXT } },
} as const;

function guestConnection({ fetch }: GuestTransport): GuestConnection {
  return {
    fetch,
    health: async () => false,
    startup: async () => Option.none(),
    execute: async () => {
      throw new Error('The transfer fixture does not execute commands');
    },
  };
}

function recordedFailure({ lines }: { readonly lines: ReadonlyArray<unknown> }): Readonly<Record<string, unknown>> {
  assert.equal(lines.length, 1);

  const line = Schema.decodeUnknownSync(Schema.String)(lines[0]);
  const record = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(JSON.parse(line));
  const { elapsedMs, ...metadata } = record;

  assert.equal(typeof elapsedMs, 'number');

  return metadata;
}

async function transferResponse({ response }: { readonly response: Response }): Promise<Response> {
  const guest = guestConnection({ fetch: async () => response });

  return await workspaceRequest({ ...request, guest });
}

async function rejectedFetch(): Promise<Response> {
  const guest = guestConnection({
    fetch: async () => {
      throw new Error(PRIVATE_TEXT);
    },
  });

  return await workspaceRequest({ ...request, guest });
}

const metadata = {
  event: 'sandbox.workspace_transfer_failed',
  machineId,
  generation,
  step: WorkspaceStep.Part,
  part: PART_INDEX,
} as const;

const cases = [
  {
    name: 'a failed transfer fetch reports its boundary without private transport text',
    run: rejectedFetch,
    failure: { _tag: 'WorkspaceTransferFailed', reason: FAILURE_REASON },
    diagnostic: { phase: 'fetch' },
  },
  {
    name: 'a rejected transfer reports its status and validated ray without its headers or body',
    run: async () => {
      const response = new Response(PRIVATE_TEXT, {
        status: HttpStatusCode.Unavailable,
        headers: {
          [HttpHeader.CloudflareRay]: RAY,
          [HttpHeader.Authorization]: PRIVATE_TEXT,
          [HttpHeader.Location]: PRIVATE_TEXT,
        },
      });

      return await transferResponse({ response });
    },
    failure: { _tag: 'WorkspaceTransferFailed', reason: PRIVATE_TEXT },
    diagnostic: { phase: 'http', status: HttpStatusCode.Unavailable, cloudflareRay: RAY },
  },
  {
    name: 'a malformed correlation header is omitted from transfer diagnostics',
    run: async () => {
      const response = new Response(PRIVATE_TEXT, {
        status: HttpStatusCode.Unavailable,
        headers: { [HttpHeader.CloudflareRay]: `${RAY} ${PRIVATE_TEXT}` },
      });

      return await transferResponse({ response });
    },
    failure: { _tag: 'WorkspaceTransferFailed', reason: PRIVATE_TEXT },
    diagnostic: { phase: 'http', status: HttpStatusCode.Unavailable },
  },
  {
    name: 'a failed rejection body reports body work rather than an HTTP rejection',
    run: async () => {
      const body = new ReadableStream({ start: (controller) => controller.error(new Error(PRIVATE_TEXT)) });
      const response = new Response(body, { status: HttpStatusCode.Unavailable });

      return await transferResponse({ response });
    },
    failure: { _tag: 'WorkspaceTransferFailed', reason: FAILURE_REASON },
    diagnostic: { phase: 'body', status: HttpStatusCode.Unavailable },
  },
  {
    name: 'metadata decode failures report the response without private schema input',
    run: async () => {
      const response = new Response(PRIVATE_TEXT);
      const codec = Schema.fromJsonString(Schema.Int);

      return await observeWorkspaceTransfer({
        ...identity,
        phase: WorkspaceTransferPhase.ResponseBody,
        failurePhase: 'decode',
        response: Option.some(response),
        run: async () => Schema.decodeUnknownSync(codec)(await response.text()),
      });
    },
    failure: { _tag: 'WorkspaceTransferFailed' },
    diagnostic: { phase: 'decode', status: HttpStatusCode.Ok },
  },
] as const;

for (const fixture of cases) {
  void test(fixture.name, { timeout: 5000 }, async (context) => {
    const lines: Array<unknown> = [];

    context.mock.method(console, 'error', (line: unknown) => lines.push(line));

    await assert.rejects(fixture.run(), fixture.failure);

    assert.deepEqual(recordedFailure({ lines }), { ...metadata, ...fixture.diagnostic });
  });
}

void test('a diagnostic sink failure cannot replace the transfer failure', { timeout: 5000 }, async (context) => {
  context.mock.method(console, 'error', () => {
    throw new Error('fixture diagnostic sink is unavailable');
  });

  await assert.rejects(rejectedFetch(), { _tag: 'WorkspaceTransferFailed', reason: FAILURE_REASON });
});

const CHECKPOINT_CONTENT = 'checkpoint fixture data';
const CHECKPOINT_OWNER = 'required-checkpoint';
const RECOVERY_UPLOADED_PARTS = 1000;
const RECOVERY_ELAPSED = Duration.minutes(8);
const checkpointOperation = SandboxOperationId.make('d0512f6f-c8f3-4d93-9c8f-617fcd550833');
const drain = FileCheckpointPurpose.cases.Drain.make({ operationId: checkpointOperation, machineId });

function unexpectedCheckpointOperation(): never {
  throw new Error('unexpected checkpoint fixture operation');
}

type CheckpointFixtureInput = GuestTransport & {
  readonly purpose?: FileCheckpointPurpose;
  readonly uploadedParts?: number;
};

function checkpointPartFixture({ fetch, purpose = drain, uploadedParts = 0 }: CheckpointFixtureInput) {
  const { store, close } = sqliteStore();
  const now = DateTime.nowUnsafe();
  const contents = new TextEncoder().encode(CHECKPOINT_CONTENT);
  const sha256 = createHash('sha256').update(contents).digest('hex');
  const bytes = SANDBOX_ARCHIVE_PART_BYTES * uploadedParts + contents.byteLength;
  const archive = { bytes, parts: uploadedParts + 1, sha256 };
  const part = uploadedParts;
  const parent = Option.none();
  const capturedSequence = Option.none();

  store.openMachine({ machineId, now });
  store.readyMachine({ machineId, now });

  if (FileCheckpointPurpose.guards.Recovery(purpose)) {
    store.recoverWorkspace({ machineId, generation: purpose.recoveryGeneration, reason: 'previous save expired' });
  }

  store.claimFileCheckpoint({ purpose, now });
  store.saveCheckpoint({
    generation,
    parent,
    machineId,
    startedAt: now,
    archive: Option.some(archive),
    part,
    capturedSequence,
    isAborting: false,
    purpose,
  });

  const { workspace, objects } = transferStorage({ sha256 });
  const checkpoint = Option.getOrThrow(store.workspace().checkpoint);
  const guest = guestConnection({ fetch });

  return { store, close, workspace, checkpoint, guest, part, archive, contents, objects };
}

function transferStorage({ sha256 }: { readonly sha256: string }) {
  const objects = new Map<string, Uint8Array>();

  function objectMetadata({ key, size }: Pick<R2Object, 'key' | 'size'>) {
    return {
      key,
      size,
      storageClass: 'Standard',
      uploaded: new Date(0),
      etag: 'fixture',
      httpEtag: '"fixture"',
      version: 'fixture',
      checksums: { toJSON: () => ({}) },
      writeHttpMetadata: () => undefined,
    };
  }

  const bucket: R2Bucket = {
    put: async (key, value) => {
      assert.ok(value instanceof Uint8Array);
      objects.set(key, value);

      return objectMetadata({ key, size: value.byteLength });
    },
    head: async () => null,
    get: async (key) => {
      const value = objects.get(key);

      if (value === undefined) {
        return null;
      }

      return {
        ...objectMetadata({ key, size: value.byteLength }),
        customMetadata: { archiveSha256: sha256 },
        body: new ReadableStream(),
        bodyUsed: false,
        arrayBuffer: async () => value.slice().buffer,
        bytes: unexpectedCheckpointOperation,
        text: unexpectedCheckpointOperation,
        json: unexpectedCheckpointOperation,
        blob: unexpectedCheckpointOperation,
      };
    },
    list: unexpectedCheckpointOperation,
    delete: unexpectedCheckpointOperation,
    createMultipartUpload: unexpectedCheckpointOperation,
    resumeMultipartUpload: unexpectedCheckpointOperation,
  };

  const workspace = { bucket, owner: CHECKPOINT_OWNER };

  return { workspace, objects };
}

void test('archive capture reports only bounded counts and never stores guest telemetry', async (context) => {
  const lines: Array<unknown> = [];
  const log = context.mock.method(console, 'log', (line: unknown) => lines.push(line));
  const archive = { bytes: 1, parts: 1, sha256: 'a'.repeat(64) };
  const headers = new Headers({ [HttpHeader.Authorization]: PRIVATE_TEXT });
  const fetch = context.mock.fn<GuestTransport['fetch']>(async () => Response.json(archive, { headers }));
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: HttpStatusCode.NoContent }));
  const fixture = checkpointPartFixture({ fetch });
  context.after(fixture.close);
  const { store } = fixture;

  async function capture(): Promise<void> {
    store.saveCheckpoint({ ...fixture.checkpoint, archive: Option.none() });
    const checkpoint = Option.getOrThrow(store.workspace().checkpoint);
    await archiveCheckpoint({ ...fixture, checkpoint, provider: checkpointProvider(fixture) });
  }

  await capture();
  assert.ok(Option.isNone(Option.getOrThrow(store.workspace().checkpoint).archive));
  await capture();
  headers.set(HttpHeader.MechaneCheckpointTarBytes, PRIVATE_TEXT);
  await capture();
  headers.set(HttpHeader.MechaneCheckpointTarBytes, String(WORKSPACE_MAX_BYTES + 1));
  await capture();
  assert.deepEqual(lines, []);
  headers.set(HttpHeader.MechaneCheckpointTarBytes, String(WORKSPACE_MAX_BYTES));
  await capture();
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(Schema.decodeUnknownSync(Schema.String)(lines[0])), {
    event: 'sandbox.checkpoint_captured',
    machineId,
    generation,
    purpose: drain._tag,
    mode: 'full',
    tarBytes: WORKSPACE_MAX_BYTES,
    tarLimitBytes: WORKSPACE_MAX_BYTES,
    gzipBytes: archive.bytes,
    gzipLimitBytes: WORKSPACE_ARCHIVE_MAX_BYTES,
    isUnderPressure: true,
  });
  log.mock.mockImplementationOnce(() => {
    throw new Error(PRIVATE_TEXT);
  });
  await capture();
  assert.deepEqual(Option.getOrThrow(Option.getOrThrow(store.workspace().checkpoint).archive), archive);
});

void test('a small differential warns when tar overhead puts the next full save at risk', { timeout: 5000 }, () => {
  const differential = { bytes: 1, parts: 1, sha256: 'a'.repeat(64) };
  const archive = { baseline: { generation, ...differential }, differential };
  const response = new Response(null, {
    headers: { [HttpHeader.MechaneCheckpointTarBytes]: '10240', [HttpHeader.MechaneCheckpointInventoryBytes]: '1' },
  });

  assert.equal(Option.getOrThrow(archiveCapture({ archive, response })).isUnderPressure, false);
  response.headers.set(HttpHeader.MechaneCheckpointEstimatedTarBytes, String(WORKSPACE_MAX_BYTES + 1));
  assert.equal(Option.getOrThrow(archiveCapture({ archive, response })).isUnderPressure, true);
});

function checkpointProvider({ guest }: { readonly guest: GuestConnection }): MachineProvider {
  return {
    startupTimeout: () => Duration.zero,
    start: unexpectedCheckpointOperation,
    connect: async (input) => {
      assert.equal(input.machineId, machineId);

      return Option.some(guest);
    },
    isAbsent: async () => false,
    confirmsIdentity: async () => false,
    stop: unexpectedCheckpointOperation,
    restoredWorkspace: async () => false,
    snapshotReport: async () => Option.none(),
  };
}

function interruptFirstPartRead({ mock }: TestContext, error: Error) {
  const fetch = mock.fn<GuestTransport['fetch']>(async () => new Response(CHECKPOINT_CONTENT));

  fetch.mock.mockImplementationOnce(async () => {
    throw error;
  });

  return fetch;
}

void test('a required checkpoint survives a lost part response', { timeout: 5000 }, async (context) => {
  const fetch = interruptFirstPartRead(context, new Error('guest connection closed before headers'));

  const fixture = checkpointPartFixture({ fetch });

  context.after(fixture.close);

  await uploadCheckpointPart(fixture);

  const part = Option.some(fixture.part);
  const step = WorkspaceStep.Part;
  const path = guestWorkspacePath({ machineId, generation, step, part });
  const expectedRead = { path, method: HttpMethod.Get };
  const reads = fetch.mock.calls.map(({ arguments: [input] }) => ({ path: input.path, method: input.init.method }));
  const key = workspacePartKey({ owner: CHECKPOINT_OWNER, generation, part });

  assert.deepEqual(reads, [expectedRead, expectedRead]);
  assert.deepEqual(fixture.objects.get(key), fixture.contents);
});

function interruptedPart(): Response {
  const stream = new ReadableStream({
    start: (controller) => controller.enqueue(new Uint8Array([1])),
    pull: (controller) => controller.error(new Error(PRIVATE_TEXT)),
  });

  return new Response(stream);
}

void test(
  'a lost body restarts the immutable part without appending partial bytes',
  { timeout: 5000 },
  async (context) => {
    const fetch = context.mock.fn<GuestTransport['fetch']>(async () => new Response(CHECKPOINT_CONTENT));

    fetch.mock.mockImplementationOnce(async () => interruptedPart());

    const fixture = checkpointPartFixture({ fetch });

    context.after(fixture.close);
    await uploadCheckpointPart(fixture);

    assert.deepEqual([...fixture.objects.values()], [fixture.contents]);
  },
);

void test(
  'two interrupted reads leave one private failed drain for explicit recovery',
  { timeout: 5000 },
  async (context) => {
    const fetch = interruptFirstPartRead(context, new Error(PRIVATE_TEXT));

    fetch.mock.mockImplementationOnce(async () => interruptedPart(), 1);

    const fixture = checkpointPartFixture({ fetch });

    context.after(fixture.close);

    const provider = checkpointProvider(fixture);

    await advanceCheckpoint({ ...fixture, provider });

    const recovery = Option.getOrThrow(fixture.store.workspace().recovery);

    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(fixture.objects.size, 0);
    assert.equal(recovery.generation, generation);
    assert.equal(recovery.reason.includes(PRIVATE_TEXT), false);
    assert.deepEqual(Option.getOrThrow(fixture.store.fileCheckpointResult({ purpose: drain })), {
      _tag: 'Failed',
      reason: recovery.reason,
    });
  },
);

void test('a guest timeout remains a terminal refusal without leaking its body', { timeout: 5000 }, async (context) => {
  const evidence = Schema.encodeSync(GuestWorkspaceFailure)({
    failureClass: CheckpointFailureClass.Timeout,
    guestElapsedMs: 18000,
  });
  const body = JSON.stringify(evidence);
  const fetch = context.mock.fn<GuestTransport['fetch']>(
    async () => new Response(body, { status: HttpStatusCode.Unavailable }),
  );
  const fixture = checkpointPartFixture({ fetch });

  context.after(fixture.close);
  const { store, checkpoint } = fixture;

  store.claimSandboxStop({
    machineId: Option.some(machineId),
    operationId: drain.operationId,
    phase: SandboxStopPhase.Checkpointing,
    requestedAt: Option.some(checkpoint.startedAt),
    updatedAt: checkpoint.startedAt,
    generation: Option.none(),
    lastError: Option.none(),
    recoveryAction: SandboxRecoveryAction.Wait,
  });

  store.saveCheckpoint({ ...checkpoint, archive: Option.none() });

  const pending = Option.getOrThrow(store.workspace().checkpoint);

  await advanceCheckpoint({ ...fixture, checkpoint: pending, provider: checkpointProvider(fixture) });

  const recovery = Option.getOrThrow(store.workspace().recovery);
  const report = installedWorkspaceEvidence({ store });

  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(recovery.reason.includes(body), false);
  assert.equal(Option.getOrThrow(report.failureClass), CheckpointFailureClass.Timeout);
  assert.equal(Option.getOrThrow(report.failureElapsedMs), evidence.guest_elapsed_ms);
});

void test(
  'failed manifest publication retains recovery after the last part advances',
  { timeout: 5000 },
  async (context) => {
    const fixture = checkpointPartFixture({ fetch: async () => new Response(CHECKPOINT_CONTENT) });

    context.after(fixture.close);

    const put = context.mock.method(fixture.workspace.bucket, 'put');

    put.mock.mockImplementationOnce(async () => {
      throw new Error(PRIVATE_TEXT);
    }, 1);

    await advanceCheckpoint({ ...fixture, provider: checkpointProvider(fixture) });

    const { head, recovery } = fixture.store.workspace();

    assert.ok(Option.isNone(head));
    assert.equal(Option.getOrThrow(recovery).generation, generation);
    assert.equal(Option.getOrThrow(recovery).reason.includes(PRIVATE_TEXT), false);
  },
);

function restorePartFixture(
  context: TestContext,
  capabilities: Pick<GuestStatus, 'isRestorePartReplaySupported'> = { isRestorePartReplaySupported: true },
  part = WORKSPACE_RESTORE_CONCURRENT_PARTS,
) {
  const { store, close } = sqliteStore();
  context.after(close);

  const now = DateTime.nowUnsafe();
  const deadline = DateTime.addDuration(now, WORKSPACE_OPERATION_TIMEOUT);
  const pending = [part, part + 1];
  const parts = part + pending.length;
  const archive = { bytes: parts * SANDBOX_ARCHIVE_PART_BYTES, parts, sha256: 'a'.repeat(64) };
  const restoration = { machineId, generation, part, startedAt: now, source: WorkspaceRestoreSource.Archive };

  store.commitWorkspace({
    generation,
    archive,
    parent: Option.none(),
    manifestSha256: Option.none(),
    capturedMachineId: Option.none(),
    capturedAt: Option.none(),
    capturedSequence: Option.none(),
    shouldClearRecovery: false,
  });
  store.openMachine({ machineId, now });
  store.beginStartup({ machineId, now, deadlineAt: deadline });
  store.saveRestoration(restoration);

  const { workspace, objects } = transferStorage(archive);
  const paths = pending
    .map((index) => {
      const selected = Option.some(index);
      const key = workspacePartKey({ owner: workspace.owner, generation, part: selected });
      objects.set(key, new Uint8Array(SANDBOX_ARCHIVE_PART_BYTES));

      return guestWorkspacePath({ machineId, generation, step: WorkspaceStep.Part, part: selected });
    })
    .toSorted();

  const bootstrap = {
    phase: StartupPhase.GuestReady,
    startedAt: now,
    updatedAt: now,
    steps: [],
    failure: Option.none(),
  };
  const status = { bootstrap, restoration: Option.none(), ...capabilities };
  const fetch = context.mock.fn<GuestTransport['fetch']>(async () => new Response());
  const guest = { ...guestConnection({ fetch }), startup: async () => Option.some(status) };
  const provider = checkpointProvider({ guest });

  return { store, machineId, deadline, workspace, provider, restoration, fetch, paths, parts, objects };
}

async function lostPartResponse(): Promise<Response> {
  throw new DOMException('guest response timed out', 'TimeoutError');
}

for (const error of [{ code: 'ECONNRESET' }, { code: 10001, retryable: true }]) {
  void test(`restore rereads only the lost body (${error.code}) before PUT`, { timeout: 5000 }, async (context) => {
    const fixture = restorePartFixture(context);
    const { workspace, restoration, fetch, paths } = fixture;
    const key = workspacePartKey({ owner: workspace.owner, generation, part: Option.some(restoration.part) });
    const object = await workspace.bucket.get(key);
    assert.ok(object);

    const read = context.mock.method(workspace.bucket, 'get');
    context.mock.method(object, 'arrayBuffer', async () => {
      throw Object.assign(new Error('Interrupted read'), error);
    });
    read.mock.mockImplementationOnce(async () => object);

    assert.equal(await awaitHealth(fixture), true);
    const keys = read.mock.calls.map(({ arguments: [requested] }) => requested);
    assert.deepEqual(keys.toSorted(), [...fixture.objects.keys(), key].toSorted());
    const sent = fetch.mock.calls.map(({ arguments: [message] }) => message.path);
    const activate = guestWorkspacePath({ machineId, generation, step: WorkspaceStep.Restore, part: Option.none() });
    assert.equal(sent.pop(), activate);
    assert.deepEqual(sent.toSorted(), paths);
  });
}

void test(
  'a lost restore part response replays the unfinished batch before activation',
  { timeout: 5000 },
  async (context) => {
    const fixture = restorePartFixture(context);
    const { fetch, store, paths, restoration, deadline, parts } = fixture;
    fetch.mock.mockImplementationOnce(lostPartResponse);

    assert.equal(await awaitHealth(fixture), false);
    assert.deepEqual(Option.getOrThrow(store.workspace().restoration), restoration);
    const startup = Option.getOrThrow(store.latestStartup());
    assert.deepEqual(startup.deadlineAt, deadline);
    assert.ok(Option.isNone(startup.progress.failure));
    function sentPaths() {
      return fetch.mock.calls.map(({ arguments: [sent] }) => sent.path);
    }

    assert.deepEqual(sentPaths().toSorted(), paths);

    assert.equal(await awaitHealth(fixture), true);
    assert.deepEqual(Option.getOrThrow(store.workspace().restoration), { ...restoration, part: parts });
    const replay = sentPaths().slice(paths.length);
    const activate = guestWorkspacePath({ machineId, generation, step: WorkspaceStep.Restore, part: Option.none() });
    assert.equal(replay.at(-1), activate);
    assert.deepEqual(replay.slice(0, -1).toSorted(), paths);
  },
);

for (const [field, change] of [
  ['cursor', { part: 0 }],
  ['generation', { generation: RecordId.make('fe1714ec-45fe-49b4-946c-b4869417d4ac') }],
] as const) {
  void test(`a replay cannot advance a changed restore ${field}`, { timeout: 5000 }, async (context) => {
    const fixture = restorePartFixture(context);
    const { fetch, store, restoration, paths } = fixture;
    const replacement = { ...restoration, ...change };
    fetch.mock.mockImplementationOnce(lostPartResponse);
    assert.equal(await awaitHealth(fixture), false);

    fetch.mock.mockImplementationOnce(async () => {
      store.saveRestoration(replacement);

      return new Response();
    }, paths.length + 1);

    assert.equal(await awaitHealth(fixture), false);
    assert.deepEqual(Option.getOrThrow(store.workspace().restoration), replacement);
  });
}

void test(
  'an older guest cannot replay a restore part that may still be writing',
  { timeout: 5000 },
  async (context) => {
    const fixture = restorePartFixture(context, {});
    const restarted = restorePartFixture(context, {});
    fixture.store.saveRestoration({ ...fixture.restoration, isLegacyBatchReady: true });
    fixture.fetch.mock.mockImplementationOnce(async () => {
      restarted.store.saveRestoration(Option.getOrThrow(fixture.store.workspace().restoration));

      return await lostPartResponse();
    });

    await assert.rejects(awaitHealth(fixture), {
      _tag: 'WorkspaceTransferFailed',
      failureClass: CheckpointFailureClass.Timeout,
    });
    assert.deepEqual(
      Option.getOrThrow(fixture.store.latestStartup()).progress.failure,
      Option.some(StartupFailure.Restore),
    );

    await assert.rejects(awaitHealth(restarted), {
      _tag: 'WorkspaceTransferFailed',
      failureClass: CheckpointFailureClass.GenerationConflict,
    });
    assert.equal(restarted.fetch.mock.callCount(), 0);
  },
);

void test('an older guest can resume a settled batch after a pending response', { timeout: 5000 }, async (context) => {
  const fixture = restorePartFixture(context, {}, 0);
  fixture.store.clearRestoration(fixture.restoration);
  fixture.fetch.mock.mockImplementationOnce(async () => new Response(null, { status: HttpStatusCode.NoContent }));

  assert.equal(await awaitHealth(fixture), false);
  assert.equal(Option.getOrThrow(fixture.store.workspace().restoration).part, 0);
  assert.equal(await awaitHealth(fixture), true);
});

void test('an interrupted part cannot hide a sibling guest refusal', { timeout: 5000 }, async (context) => {
  const fixture = restorePartFixture(context);
  const { fetch, store } = fixture;
  const failureClass = CheckpointFailureClass.Timeout;
  const evidence = Schema.encodeSync(GuestWorkspaceFailure)({ failureClass, guestElapsedMs: 1 });
  fetch.mock.mockImplementationOnce(lostPartResponse);
  fetch.mock.mockImplementationOnce(async () => Response.json(evidence, { status: HttpStatusCode.Unavailable }), 1);

  await assert.rejects(awaitHealth(fixture), { _tag: 'WorkspaceTransferFailed', failureClass, guestElapsedMs: 1 });
  assert.deepEqual(Option.getOrThrow(store.workspace().restoration), fixture.restoration);
  assert.deepEqual(Option.getOrThrow(store.latestStartup()).progress.failure, Option.some(StartupFailure.Restore));
});

void test('a missing restore part remains terminal alongside a lost response', { timeout: 5000 }, async (context) => {
  const fixture = restorePartFixture(context);
  const part = fixture.restoration.part + 1;
  const key = workspacePartKey({ owner: fixture.workspace.owner, generation, part: Option.some(part) });
  fixture.objects.delete(key);
  fixture.fetch.mock.mockImplementationOnce(lostPartResponse);

  await assert.rejects(awaitHealth(fixture), { _tag: 'WorkspaceSnapshotMissing', generation, part });
  assert.deepEqual(Option.getOrThrow(fixture.store.workspace().restoration), fixture.restoration);
});

void test('a lost restore acknowledgement can poll the same generation again', async (context) => {
  const fetch = context.mock.fn<GuestTransport['fetch']>(async () => new Response());

  fetch.mock.mockImplementationOnce(async () => {
    throw new Error('guest closed the connection');
  });

  const { store, close } = sqliteStore();

  context.after(close);

  const sha256 = createHash('sha256').update('a').digest('hex');
  const archive = { bytes: 1, parts: 1, sha256 };

  const restoration = {
    machineId,
    generation,
    part: archive.parts,
    startedAt: DateTime.nowUnsafe(),
    source: WorkspaceRestoreSource.Archive,
  };

  store.saveRestoration(restoration);

  const input = { store, guest: guestConnection({ fetch }), restoration, archive };

  assert.equal(await activateSnapshot(input), false);
  assert.equal(await activateSnapshot(input), true);

  const paths = fetch.mock.calls.map(({ arguments: [sent] }) => sent.path);
  const path = guestWorkspacePath({ machineId, generation, step: WorkspaceStep.Restore, part: Option.none() });

  assert.deepEqual(paths, [path, path]);
});

void test('a checkpoint part HTTP rejection is terminal', { timeout: 5000 }, async (context) => {
  const reason = 'TimeoutError: fixture refused the checkpoint part';

  const fetch = context.mock.fn<GuestTransport['fetch']>(
    async () => new Response(reason, { status: HttpStatusCode.Unavailable }),
  );

  const fixture = checkpointPartFixture({ fetch });

  context.after(fixture.close);

  await assert.rejects(uploadCheckpointPart(fixture), { _tag: 'WorkspaceTransferFailed', reason });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fixture.objects.size, 0);
});

void test('same-guest recovery can retry a part and publish after the ordinary checkpoint deadline', async (context) => {
  const now = Date.now();

  context.mock.timers.enable({ apis: ['Date'], now });

  const purpose = FileCheckpointPurpose.cases.Recovery.make({
    operationId: checkpointOperation,
    machineId,
    recoveryGeneration: RecordId.make('8197140a-1858-4883-a807-b66447da9094'),
    committedGeneration: Option.none(),
  });

  const fetch = interruptFirstPartRead(context, new DOMException('checkpoint part response timed out', 'TimeoutError'));

  const fixture = checkpointPartFixture({ fetch, purpose, uploadedParts: RECOVERY_UPLOADED_PARTS });

  context.after(fixture.close);

  const provider = checkpointProvider({ guest: fixture.guest });

  context.mock.timers.setTime(now + Duration.toMillis(RECOVERY_ELAPSED));

  const input = { ...fixture, provider, purpose };
  const pending = await runRecoveryCheckpoint(input);

  assert.equal(pending._tag, 'Pending');

  await advanceCheckpoint(input);

  assert.deepEqual(Option.getOrThrow(fixture.store.fileCheckpointResult({ purpose })), {
    _tag: 'Committed',
    generation,
  });
  assert.equal(Option.isNone(fixture.store.workspace().recovery), true);
});

void test('after an interrupted automatic transfer the guest must acknowledge its original lease before retirement', async (context) => {
  const purpose = FileCheckpointPurpose.cases.Automatic.make({ operationId: SandboxOperationId.make(generation) });
  const release = guestWorkspacePath({ machineId, generation, step: WorkspaceStep.Release, part: Option.none() });
  const state = { isReleaseAccepted: false };

  const fetch: GuestTransport['fetch'] = async ({ path, init }) => {
    if (path !== release || init.method !== HttpMethod.Delete) {
      throw new Error('the transfer was interrupted');
    }

    assert.equal(new Headers(init.headers).get(HttpHeader.MechaneCheckpointLease), String(fixture.checkpoint.lease));

    if (state.isReleaseAccepted) {
      return new Response();
    }

    return new Response(null, { status: HttpStatusCode.NoContent });
  };

  const fixture = checkpointPartFixture({ fetch, purpose });

  context.after(fixture.close);

  const provider = checkpointProvider({ guest: fixture.guest });
  const input = { ...fixture, provider };

  await advanceCheckpoint(input);
  await advanceWorkspace({ ...input, shouldAdmitCommand: true });

  const held = Option.getOrThrow(fixture.store.workspace().checkpoint);

  assert.equal(held.generation, generation);
  assert.equal(held.isAborting, true);
  assert.equal(Option.isNone(fixture.store.workspace().retired), true);

  state.isReleaseAccepted = true;

  await advanceCheckpoint({ ...input, checkpoint: held });
  assert.equal(Option.isNone(fixture.store.workspace().checkpoint), true);
  assert.equal(Option.getOrThrow(fixture.store.workspace().retired), generation);
  assert.equal(Option.isSome(fixture.store.workspace().checkpointError), true);
  assert.equal(Option.isNone(fixture.store.workspace().head), true);
});
