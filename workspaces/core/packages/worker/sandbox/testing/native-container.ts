import { SandboxContainerNetwork, SandboxWebAccess } from '@mechane/deployment';
import { HttpStatusCode, MachineId, RecordId } from '@mechane/records';
import type { EgressGatewayProps } from '@mechane/sandbox-egress';
import { AllocationPhase, managedAllocationStore } from '@mechane/sandbox-store';
import type { WorkspaceSnapshot } from '@mechane/sandbox-store';
import {
  GUEST_VARIABLES,
  ManagedRuntimeSpec,
  NativeSnapshotCaptureStatus,
  NativeSnapshotSelection,
} from '@mechane/sandbox-wire';
import { serialCalls } from '@mechane/utilities';
import { Deferred, Duration, Effect, Option, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { containerProvider } from '../src/providers/container-provider.ts';
import { MachineCall, normalizeMachineCall } from '../src/providers/machine-call.ts';
import type { ContainerProviderInput } from '../src/providers/types.ts';
import { createManagedMachineController } from '../src/service/managed-machine-controller.ts';
import type { MachineProvider, MachineStartInput } from '../src/types.ts';
import { sqliteStore } from './store/sqlite-store.ts';

const machineId = MachineId.make('d0649924-d872-4d32-9ec7-23e663c81cd0');
const input: Readonly<MachineStartInput> = { machineId, checkpoint: Option.none<WorkspaceSnapshot>() };
const DIGEST_CHARACTERS = 64;
const CACHE_BYTES = 1024;
const INITIAL_AND_SNAPSHOT_ATTEMPTS = 2;
const PORTABLE_FALLBACK_ATTEMPTS = 3;
const EXPIRED_CACHE_AGE = Duration.days(30);

type FixtureInput = {
  readonly isRunning?: boolean;
  readonly labels?: Readonly<Record<string, string>>;
  readonly inspectionError?: Error;
  readonly isMetadataMissing?: boolean;
  readonly shouldRejectSnapshot?: boolean;
  readonly shouldRetainSnapshotInstance?: boolean;
  readonly shouldStopDuringInspection?: boolean;
  readonly captureError?: Error;
  readonly capture?: () => Promise<ContainerSnapshot>;
  readonly shouldFailDiagnosticWrites?: boolean;
  readonly containerNetwork?: SandboxContainerNetwork;
};

type ControllerLifecycle = Omit<Parameters<typeof createManagedMachineController>[0], 'storage'>;

type NativeFixture = {
  readonly allocation: ReturnType<typeof managedAllocationStore>;
  readonly openController: (lifecycle: ControllerLifecycle) => ReturnType<typeof createManagedMachineController>;
  readonly provider: MachineProvider;
  readonly snapshotError: Error;
  readonly startedOptions: ReadonlyArray<ContainerStartupOptions>;
  readonly gatewayProps: ReadonlyArray<EgressGatewayProps>;
  readonly counts: () => {
    readonly starts: number;
    readonly destroys: number;
    readonly inspections: number;
    readonly renewals: number;
    readonly snapshotStarts: number;
    readonly startRequests: number;
  };
  readonly settle: () => Promise<void>;
};

function createNativeFixture({
  isRunning = false,
  labels = {},
  inspectionError,
  isMetadataMissing = false,
  shouldRejectSnapshot = false,
  shouldRetainSnapshotInstance = false,
  shouldStopDuringInspection = false,
  captureError,
  capture,
  shouldFailDiagnosticWrites = false,
  containerNetwork = SandboxContainerNetwork.Direct,
}: FixtureInput = {}): NativeFixture {
  let running = isRunning;
  let activeLabels = labels;
  let starts = 0;
  let destroys = 0;
  let inspections = 0;
  let renewals = 0;
  let snapshotStarts = 0;
  let startRequests = 0;
  const snapshotError = new Error('snapshot cannot be restored');
  let stopped = Deferred.makeUnsafe<void>();
  const observations: Array<Promise<unknown>> = [];
  const stored = new Map<string, unknown>();
  const startedOptions: Array<ContainerStartupOptions> = [];
  const gatewayProps: Array<EgressGatewayProps> = [];

  const container: Container = {
    images: {},
    get running() {
      return running;
    },
    inspect: async () => {
      inspections += 1;

      if (!running) {
        throw new Error('The container has not been started');
      }

      if (inspectionError !== undefined) {
        throw inspectionError;
      }

      if (isMetadataMissing) {
        return null;
      }

      if (shouldStopDuringInspection) {
        running = false;

        await Effect.runPromise(Deferred.succeed(stopped, undefined));
      }

      return { image: 'qualified-image', labels: activeLabels };
    },
    start: (options = {}) => {
      startRequests += 1;
      startedOptions.push(options);

      assert.equal(running, false, 'a live instance cannot start twice');

      if (options.containerSnapshot !== undefined) {
        snapshotStarts += 1;

        if (shouldRejectSnapshot) {
          if (shouldRetainSnapshotInstance) {
            running = true;
            activeLabels = options.labels ?? {};
            stopped = Deferred.makeUnsafe<void>();
          }

          throw snapshotError;
        }
      }

      starts += 1;
      running = true;
      activeLabels = options.labels ?? {};
      stopped = Deferred.makeUnsafe<void>();
    },
    monitor: () => Effect.runPromise(Deferred.await(stopped)),
    destroy: async () => {
      assert.equal(running, true, 'a stopped instance needs no destroy');

      destroys += 1;
      running = false;

      await Effect.runPromise(Deferred.succeed(stopped, undefined));
    },
    setInactivityTimeout: async () => {
      renewals += 1;
      assert.equal(running, true);
    },
    getTcpPort: () => {
      throw new Error('guest identity is unavailable');
    },
    interceptOutboundHttp: async () => undefined,
    interceptOutboundHttps: async () => undefined,
    interceptAllOutboundHttp: async () => undefined,
    snapshotContainer: async () => {
      if (captureError !== undefined) {
        throw captureError;
      }

      if (capture !== undefined) {
        return await capture();
      }

      return { id: '3fe5c8b3-2628-47b7-a58e-1721e8e415de', size: CACHE_BYTES };
    },
    signal: () => {
      throw new Error('fixture does not signal processes');
    },
    exec: async () => {
      throw new Error('fixture does not execute commands');
    },
  };

  const transactions = serialCalls();

  const memoryStorage = {
    get: async (key: string): Promise<unknown> => stored.get(key),
    put: async (key: string, value: unknown): Promise<void> => {
      if (shouldFailDiagnosticWrites && key === 'workspace-cache-report') {
        throw new Error('diagnostic storage unavailable');
      }

      stored.set(key, value);
    },
    transaction: async <Value>(run: (transaction: Pick<DurableObjectStorage, 'get' | 'put'>) => Promise<Value>) =>
      await transactions.run({ run: async () => await run(storage) }),
  };

  // The native fixture adapts the generic DurableObjectStorage overloads to its in-memory map.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SDK
  const storage = memoryStorage as Pick<DurableObjectStorage, 'get' | 'put' | 'transaction'>;

  const state: ContainerProviderInput['state'] = {
    storage,
    waitUntil: (promise) => {
      observations.push(promise);
    },
  };

  const provider = containerProvider({
    container,
    state,
    onStartupExit: () => {
      assert.equal(container.running, false);
    },
    gateway: (props) => {
      gatewayProps.push(props);

      return {
        fetch: async () => new Response(null),
        connect: () => {
          throw new Error('gateway fixture does not open raw sockets');
        },
      };
    },
    containerNetwork,
    additionalTools: [],
    isBrowserSandboxDisabled: true,
    trustedCertificatesPem: Option.none(),
    nativeImage: Option.some(`registry.example.invalid/qualified@sha256:${'a'.repeat(DIGEST_CHARACTERS)}`),
    instance: 'standard-1',
  });

  return {
    allocation: managedAllocationStore({ storage }),
    openController: (lifecycle) => createManagedMachineController({ ...lifecycle, storage }),
    provider,
    snapshotError,
    startedOptions,
    gatewayProps,
    counts: () => ({ starts, destroys, inspections, renewals, snapshotStarts, startRequests }),
    settle: async () => {
      await Promise.all(observations);
    },
  };
}

void test(
  'cold native lifecycle avoids unstarted inspection and rejoins the same instance',
  { timeout: 5000 },
  async () => {
    const fixture = createNativeFixture();

    assert.equal(await fixture.provider.isAbsent({ machineId }), true);
    await fixture.provider.stop(input);
    assert.equal(fixture.counts().inspections, 0);
    await fixture.provider.start(input);
    assert.equal(await fixture.provider.isAbsent({ machineId }), false);
    await fixture.provider.start(input);
    assert.equal(fixture.counts().starts, 1);
    await fixture.provider.stop(input);
    await fixture.settle();
    assert.equal(await fixture.provider.isAbsent({ machineId }), true);
    await fixture.provider.stop(input);
    assert.equal(fixture.counts().destroys, 1);

    const stopped = createNativeFixture({
      isRunning: true,
      labels: { 'mechane.machine': machineId },
      shouldStopDuringInspection: true,
    });

    await stopped.provider.stop(input);
    assert.equal(await stopped.provider.isAbsent({ machineId }), true);
    assert.equal(stopped.counts().destroys, 0);
  },
);

void test('present native instances retain their identity and inspection failures', { timeout: 5000 }, async () => {
  const inspectionError = new Error('inspection unavailable');
  const present = createNativeFixture({ isRunning: true, labels: { 'mechane.machine': machineId } });
  assert.equal(await present.provider.confirmsIdentity({ machineId }), true);
  assert.equal(present.counts().renewals, 0);

  const fixtures = [
    createNativeFixture({ isRunning: true, labels: { 'mechane.machine': 'another-machine' } }),
    createNativeFixture({ isRunning: true, isMetadataMissing: true }),
  ];

  for (const fixture of fixtures) {
    await assert.rejects(fixture.provider.start(input));
    await assert.rejects(fixture.provider.stop(input));
    assert.equal(await fixture.provider.isAbsent({ machineId }), false);
    assert.equal(fixture.counts().starts, 0);
    assert.equal(fixture.counts().destroys, 0);
  }

  const unavailable = createNativeFixture({ isRunning: true, inspectionError });

  await assert.rejects(unavailable.provider.start(input), (actual) => actual === inspectionError);
  await assert.rejects(unavailable.provider.stop(input), (actual) => actual === inspectionError);
  assert.equal(await unavailable.provider.isAbsent({ machineId }), false);
  assert.equal(unavailable.counts().destroys, 0);
});

const checkpoint: Readonly<WorkspaceSnapshot> = {
  generation: RecordId.make('430c3686-eac7-4cfa-9ca9-523d31b6d09c'),
  parent: Option.none(),
  archive: { bytes: 0, parts: 0, sha256: 'a'.repeat(DIGEST_CHARACTERS) },
  manifestSha256: Option.some('b'.repeat(DIGEST_CHARACTERS)),
  capturedMachineId: Option.some(machineId),
  capturedAt: Option.none(),
  capturedSequence: Option.none(),
};

const saved: Readonly<MachineStartInput> = { machineId, checkpoint: Option.some(checkpoint) };

void test(
  'rejected native snapshot falls back only while the physical instance is absent',
  { timeout: 5000 },
  async () => {
    for (const shouldRetainSnapshotInstance of [false, true]) {
      const fixture = createNativeFixture({ shouldRejectSnapshot: true, shouldRetainSnapshotInstance });

      await fixture.provider.start(saved);
      await fixture.provider.stop(saved);
      await fixture.settle();

      if (shouldRetainSnapshotInstance) {
        await assert.rejects(fixture.provider.start(saved), (actual) => actual === fixture.snapshotError);
        assert.equal(fixture.counts().startRequests, INITIAL_AND_SNAPSHOT_ATTEMPTS);
        assert.equal(await fixture.provider.isAbsent({ machineId }), false);
      } else {
        await fixture.provider.start(saved);
        assert.equal(fixture.counts().startRequests, PORTABLE_FALLBACK_ATTEMPTS);
      }

      assert.equal(fixture.counts().snapshotStarts, 1);

      const report = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

      assert.equal(report.selection, NativeSnapshotSelection.Rejected);
      assert.equal(await fixture.provider.restoredWorkspace({ machineId, checkpoint }), false);
      await fixture.provider.stop(input);
      await fixture.settle();
    }
  },
);

void test(
  'native cache admits only its exact unexpired checkpoint and capture failure cannot prevent retirement',
  { timeout: 5000 },
  async (context) => {
    context.mock.timers.enable({ apis: ['Date'], now: Date.now() });

    const fixture = createNativeFixture();

    await fixture.provider.start(saved);
    await fixture.provider.stop(saved);
    await fixture.settle();
    await fixture.provider.start(saved);
    assert.equal(await fixture.provider.restoredWorkspace({ machineId, checkpoint }), true);
    await fixture.provider.stop(input);
    await fixture.settle();

    const changed = { ...checkpoint, generation: RecordId.make('f8449d46-e5b9-477f-9e44-110d854b774b') };

    await fixture.provider.start({ machineId, checkpoint: Option.some(changed) });
    assert.equal(await fixture.provider.restoredWorkspace({ machineId, checkpoint: changed }), false);

    const incompatible = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

    assert.equal(incompatible.selection, NativeSnapshotSelection.Incompatible);
    await fixture.provider.stop(input);
    await fixture.settle();

    context.mock.timers.tick(Duration.toMillis(EXPIRED_CACHE_AGE));

    await fixture.provider.start(saved);
    assert.equal(await fixture.provider.restoredWorkspace({ machineId, checkpoint }), false);

    const expired = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

    assert.equal(expired.selection, NativeSnapshotSelection.Expired);
    await fixture.provider.stop(input);
    await fixture.settle();

    const failed = createNativeFixture({ captureError: new Error('private provider failure') });

    await failed.provider.start(saved);
    await failed.provider.stop(saved);
    await failed.settle();
    assert.equal(await failed.provider.isAbsent({ machineId }), true);

    const failure = Option.getOrThrow(await failed.provider.snapshotReport({ machineId }));

    assert.equal(Option.getOrThrow(failure.capture).status, NativeSnapshotCaptureStatus.Failed);
    assert.equal(JSON.stringify(failure).includes('private provider failure'), false);
    await failed.provider.start(saved);
    assert.equal(await failed.provider.restoredWorkspace({ machineId, checkpoint }), false);
    await failed.provider.stop(input);
    await failed.settle();

    const unavailable = createNativeFixture({ shouldFailDiagnosticWrites: true });

    await unavailable.provider.start(saved);
    await unavailable.provider.stop(saved);
    await unavailable.settle();
    assert.equal(await unavailable.provider.isAbsent({ machineId }), true);
  },
);

type PendingCaptureInput = { readonly context: TestContext };

type PendingCapture = {
  readonly fixture: NativeFixture;
  readonly snapshot: Deferred.Deferred<ContainerSnapshot, Error>;
};

async function stopWithPendingCapture({ context }: PendingCaptureInput): Promise<PendingCapture> {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });

  const started = Deferred.makeUnsafe<void>();
  const snapshot = Deferred.makeUnsafe<ContainerSnapshot, Error>();
  let captures = 0;

  const fixture = createNativeFixture({
    capture: async () => {
      captures += 1;

      if (captures === 1) {
        await Effect.runPromise(Deferred.succeed(started, undefined));

        return await Effect.runPromise(Deferred.await(snapshot));
      }

      return { id: 'f7133dfe-9145-452c-9c65-7560232630bd', size: CACHE_BYTES };
    },
  });

  await fixture.provider.start(saved);

  const stopping = fixture.provider.stop(saved);

  await Effect.runPromise(Deferred.await(started));
  context.mock.timers.tick(Duration.toMillis(Duration.minutes(1)) + 1);
  await stopping;

  return { fixture, snapshot };
}

void test(
  'a native snapshot completing after the wait expires remains reusable',
  { timeout: 5000 },
  async (context) => {
    const { fixture, snapshot } = await stopWithPendingCapture({ context });

    const timedOut = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

    assert.equal(Option.getOrThrow(timedOut.capture).status, NativeSnapshotCaptureStatus.TimedOut);
    assert.equal(await fixture.provider.isAbsent({ machineId }), true);
    await Effect.runPromise(
      Deferred.succeed(snapshot, { id: 'ff3b7118-479a-4df0-9494-0685c8d1aeec', size: CACHE_BYTES }),
    );
    await fixture.settle();

    const completed = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

    assert.equal(Option.getOrThrow(completed.capture).status, NativeSnapshotCaptureStatus.Saved);
    await fixture.provider.start(saved);
    assert.equal(await fixture.provider.restoredWorkspace({ machineId, checkpoint }), true);
    await fixture.provider.stop(input);
    await fixture.settle();
  },
);

void test('a late native snapshot rejection stays observed after retirement', { timeout: 5000 }, async (context) => {
  const { fixture, snapshot } = await stopWithPendingCapture({ context });

  await Effect.runPromise(Deferred.fail(snapshot, new Error('private late provider failure')));
  await fixture.settle();

  const report = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId }));

  assert.equal(Option.getOrThrow(report.capture).status, NativeSnapshotCaptureStatus.Failed);
  assert.equal(JSON.stringify(report).includes('private late provider failure'), false);
  assert.equal(await fixture.provider.isAbsent({ machineId }), true);
});

for (const { owner, id: replacement } of [
  { owner: 'the same machine', id: machineId },
  { owner: 'a replacement machine', id: MachineId.make('dc12a5fe-609a-44c3-bfea-912df81363b1') },
]) {
  void test(`late capture cannot replace a newer cache for ${owner}`, { timeout: 5000 }, async (context) => {
    const { fixture, snapshot } = await stopWithPendingCapture({ context });

    const next = {
      ...checkpoint,
      capturedMachineId: Option.some(replacement),
      generation: RecordId.make('16656f9b-49f5-4f7d-b8fa-557b77c56409'),
    };

    const nextStart = { machineId: replacement, checkpoint: Option.some(next) };

    await fixture.provider.start(nextStart);
    await fixture.provider.stop(nextStart);
    await Effect.runPromise(
      Deferred.succeed(snapshot, { id: 'ff3b7118-479a-4df0-9494-0685c8d1aeec', size: CACHE_BYTES }),
    );
    await fixture.settle();
    await fixture.provider.start(nextStart);
    assert.equal(await fixture.provider.restoredWorkspace({ machineId: replacement, checkpoint: next }), true);

    const report = Option.getOrThrow(await fixture.provider.snapshotReport({ machineId: replacement }));

    assert.equal(Option.getOrThrow(report.capture).generation, next.generation);
    assert.equal(Option.getOrThrow(report.capture).status, NativeSnapshotCaptureStatus.Saved);
    await fixture.provider.stop({ machineId: replacement, checkpoint: Option.none() });
    await fixture.settle();
  });
}

void test('an installed worker retry keeps the first negotiated result transport after a restart', async () => {
  const claim = {
    sessionId: 'sess_fixture',
    environmentId: 'env_fixture',
    workId: 'work_fixture',
    workSecret: 'fixture',
    apiOrigin: 'https://example.invalid',
  };

  for (const isToolDurabilityEnforced of [false, true]) {
    const { openController } = createNativeFixture();
    const first = { generation: 1, claim, isToolDurabilityEnforced };
    const retry = { ...first, isToolDurabilityEnforced: !isToolDurabilityEnforced };

    const base = {
      touch: async () => HttpStatusCode.Unavailable,
      providerScope: 'a'.repeat(DIGEST_CHARACTERS),
      confirmsVacancy: async () => false,
      ownsLegacyGuest: async () => false,
      release: async () => HttpStatusCode.Unavailable,
      destroy: async () => false,
    };

    const beforeHandoff = openController({
      ...base,
      start: async (handoff) => {
        assert.equal(handoff.isToolDurabilityEnforced, isToolDurabilityEnforced);

        return HttpStatusCode.Unavailable;
      },
      observed: async () => assert.fail('The guest was never handed work'),
    });

    assert.equal(await beforeHandoff.start(first), HttpStatusCode.Unavailable);

    const duringHandoff = openController({
      ...base,
      start: async (handoff) => {
        assert.equal(handoff.isToolDurabilityEnforced, isToolDurabilityEnforced);
        await handoff.beforeHandoff();

        return HttpStatusCode.Unavailable;
      },
      observed: async () => assert.fail('The first handoff had not started'),
    });

    assert.equal(await duringHandoff.start(retry), HttpStatusCode.Unavailable);

    const afterHandoff = openController({
      ...base,
      start: async () => assert.fail('A retry cannot start a second guest'),
      observed: async (handoff) => {
        assert.equal(handoff.canRetryHandoff, true);
        assert.equal(handoff.isToolDurabilityEnforced, isToolDurabilityEnforced);

        return HttpStatusCode.Accepted;
      },
    });

    assert.equal(await afterHandoff.start(retry), HttpStatusCode.Accepted);
  }
});

const decodeRuntimeSpec = Schema.decodeUnknownSync(ManagedRuntimeSpec);

function runtimeSpecFixture({
  imageHex,
  digestHex,
  toolVersion,
  webAccess,
  hosts,
}: {
  readonly imageHex: string;
  readonly digestHex: string;
  readonly toolVersion: string;
  readonly webAccess: SandboxWebAccess;
  readonly hosts: ReadonlyArray<string>;
}) {
  return decodeRuntimeSpec({
    mode: 'installed',
    image_digest: `sha256:${imageHex.repeat(DIGEST_CHARACTERS)}`,
    additional_tools: [
      {
        name: 'pincheck',
        version: toolVersion,
        version_output: `pincheck ${toolVersion}`,
        targets: {
          'linux-x64': {
            url: `https://tools.example.invalid/pincheck-${toolVersion}.tar.xz`,
            sha256: imageHex.repeat(DIGEST_CHARACTERS),
            executable: 'pincheck',
          },
        },
      },
    ],
    networking: { web_access: webAccess, additional_hosts: hosts },
    digest: `sha256:${digestHex.repeat(DIGEST_CHARACTERS)}`,
  });
}

void test(
  'concurrent sessions with distinct runtime_spec boot distinct images, tools, egress props, and snapshot cache keys',
  { timeout: 5000 },
  async () => {
    const runtimeA = runtimeSpecFixture({
      imageHex: '1',
      digestHex: 'c',
      toolVersion: '1.0.0',
      webAccess: SandboxWebAccess.Packages,
      hosts: ['alpha.example.org'],
    });

    const runtimeB = runtimeSpecFixture({
      imageHex: '2',
      digestHex: 'd',
      toolVersion: '2.0.0',
      webAccess: SandboxWebAccess.Public,
      hosts: ['beta.example.org'],
    });

    const sessionA = createNativeFixture({ containerNetwork: SandboxContainerNetwork.Gateway });
    const sessionB = createNativeFixture({ containerNetwork: SandboxContainerNetwork.Gateway });

    await Promise.all([
      sessionA.provider.start({ ...saved, runtime: Option.some(runtimeA) }),
      sessionB.provider.start({ ...saved, runtime: Option.some(runtimeB) }),
    ]);

    const [startA] = sessionA.startedOptions;
    const [startB] = sessionB.startedOptions;

    assert.ok(startA !== undefined && startB !== undefined);
    assert.equal(startA.image, `registry.example.invalid/qualified@sha256:${'1'.repeat(DIGEST_CHARACTERS)}`);
    assert.equal(startB.image, `registry.example.invalid/qualified@sha256:${'2'.repeat(DIGEST_CHARACTERS)}`);
    assert.equal(startA.env?.[GUEST_VARIABLES.runtimeDigest], runtimeA.digest);
    assert.equal(startB.env?.[GUEST_VARIABLES.runtimeDigest], runtimeB.digest);
    assert.equal(startA.env?.[GUEST_VARIABLES.imageDigest], Option.getOrThrow(runtimeA.imageDigest));
    assert.equal(startB.env?.[GUEST_VARIABLES.imageDigest], Option.getOrThrow(runtimeB.imageDigest));
    assert.ok((startA.env?.[GUEST_VARIABLES.additionalTools] ?? '').includes('1.0.0'));
    assert.ok((startB.env?.[GUEST_VARIABLES.additionalTools] ?? '').includes('2.0.0'));
    assert.deepEqual(sessionA.gatewayProps, [{ webAccess: SandboxWebAccess.Packages, hosts: ['alpha.example.org'] }]);
    assert.deepEqual(sessionB.gatewayProps, [{ webAccess: SandboxWebAccess.Public, hosts: ['beta.example.org'] }]);

    await sessionA.provider.stop({ ...saved, runtime: Option.some(runtimeA) });
    await sessionA.settle();

    // Starting the same checkpoint under a different runtime_spec must miss the snapshot cache.
    await sessionA.provider.start({ ...saved, runtime: Option.some(runtimeB) });

    const report = Option.getOrThrow(await sessionA.provider.snapshotReport({ machineId }));

    assert.equal(report.selection, NativeSnapshotSelection.Incompatible);
    assert.equal(
      sessionA.startedOptions.at(-1)?.image,
      `registry.example.invalid/qualified@sha256:${'2'.repeat(DIGEST_CHARACTERS)}`,
    );

    await sessionA.provider.stop({ ...input, runtime: Option.some(runtimeB) });
    await sessionB.provider.stop({ ...input, runtime: Option.some(runtimeB) });
    await sessionA.settle();
    await sessionB.settle();
  },
);

void test(
  'SandboxStore persists runtime_spec write-once and rejects mismatched or missing specs',
  { timeout: 5000 },
  () => {
    const { store, close } = sqliteStore();

    try {
      const runtimeA = runtimeSpecFixture({
        imageHex: '1',
        digestHex: 'c',
        toolVersion: '1.0.0',
        webAccess: SandboxWebAccess.Packages,
        hosts: ['alpha.example.org'],
      });

      const runtimeB = runtimeSpecFixture({
        imageHex: '2',
        digestHex: 'd',
        toolVersion: '2.0.0',
        webAccess: SandboxWebAccess.Packages,
        hosts: ['beta.example.org'],
      });

      assert.equal(store.bindRuntimeSpec({ runtimeSpec: Option.some(runtimeA) }), true);
      assert.equal(store.bindRuntimeSpec({ runtimeSpec: Option.some(runtimeA) }), true);
      assert.equal(store.bindRuntimeSpec({ runtimeSpec: Option.some(runtimeB) }), false);
      assert.equal(store.bindRuntimeSpec({ runtimeSpec: Option.none() }), false);

      const persisted = store.workspace().runtimeSpec;

      assert.equal(Option.getOrThrow(persisted).digest, runtimeA.digest);
    } finally {
      close();
    }
  },
);

void test(
  'MachineCall decoding accepts absent runtime, explicit undefined runtime, and pinned runtime_spec',
  { timeout: 5000 },
  () => {
    const encode = Schema.encodeSync(MachineCall);
    const decode = Schema.decodeUnknownSync(MachineCall);
    const runtimeA = runtimeSpecFixture({
      imageHex: '1',
      digestHex: 'c',
      toolVersion: '1.0.0',
      webAccess: SandboxWebAccess.Packages,
      hosts: ['alpha.example.org'],
    });

    const withoutRuntime = encode({ machineId, checkpoint: Option.none(), runtime: Option.none() });

    assert.equal('runtime' in withoutRuntime, false);

    const decodedAbsent = decode(normalizeMachineCall(withoutRuntime));

    assert.equal(decodedAbsent.machineId, machineId);
    assert.equal(Option.isNone(decodedAbsent.runtime), true);

    const withExplicitUndefined = { ...withoutRuntime };

    Object.defineProperty(withExplicitUndefined, 'runtime', { value: undefined, enumerable: true });
    assert.equal('runtime' in withExplicitUndefined, true);

    const normalizedWithUndefined = normalizeMachineCall(withExplicitUndefined);

    assert.equal('runtime' in normalizedWithUndefined, false);

    const decodedUndefined = decode(normalizedWithUndefined);

    assert.equal(decodedUndefined.machineId, machineId);
    assert.equal(Option.isNone(decodedUndefined.runtime), true);

    const withRuntime = encode({ machineId, checkpoint: Option.none(), runtime: Option.some(runtimeA) });
    const decodedPinned = decode(normalizeMachineCall(withRuntime));

    assert.equal(Option.getOrThrow(decodedPinned.runtime).digest, runtimeA.digest);
  },
);

void test('legacy retirement needs the original guest and replays an unresolved loss without a new launch', async () => {
  const { allocation, openController } = createNativeFixture();
  const target = { generation: 1, isLaunchBound: false };
  const lifecycle: ControllerLifecycle = {
    confirmsVacancy: async () => false,
    providerScope: 'a'.repeat(DIGEST_CHARACTERS),
    ownsLegacyGuest: async () => false,
    release: async () => assert.fail('An unproved owner cannot authorize retirement'),
    touch: async () => assert.fail(),
    start: async () => assert.fail('File recovery must precede a new allocation'),
    observed: async () => assert.fail(),
    destroy: async () => assert.fail(),
  };

  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.Conflict);
  await allocation.save({ generation: target.generation, state: AllocationPhase.Releasing });
  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.Conflict);

  const confirmed = openController({ ...lifecycle, ownsLegacyGuest: async () => true });

  await confirmed.withRelease({
    generation: target.generation,
    run: async () => {
      const held = Option.getOrThrow(await allocation.read());

      assert.equal(held.providerScope, lifecycle.providerScope);
    },
  });

  const absent = openController({ ...lifecycle, release: async () => HttpStatusCode.Gone });

  assert.equal(await absent.release(target), HttpStatusCode.Gone);

  const recovered = openController(lifecycle);
  const changed = openController({ ...lifecycle, providerScope: 'b'.repeat(DIGEST_CHARACTERS) });

  assert.equal(await recovered.release(target), HttpStatusCode.Gone);
  assert.equal(await changed.release(target), HttpStatusCode.Conflict);
  assert.equal(await recovered.release({ ...target, generation: target.generation + 1 }), HttpStatusCode.Conflict);

  const claim = {
    sessionId: 'sesn_retry',
    environmentId: 'env_retry',
    workId: 'work_retry',
    workSecret: 'fixture',
    apiOrigin: 'https://example.invalid',
  };

  assert.equal(
    await recovered.start({ generation: target.generation + 1, claim, isToolDurabilityEnforced: true }),
    HttpStatusCode.Conflict,
  );
});

void test('a missing launch needs a bound generation and positive vacancy before retiring', async () => {
  const { openController } = createNativeFixture();
  const target = { generation: 1, isLaunchBound: true };
  const lifecycle: ControllerLifecycle = {
    confirmsVacancy: async () => false,
    providerScope: 'a'.repeat(DIGEST_CHARACTERS),
    ownsLegacyGuest: async () => false,
    release: async () => assert.fail(),
    touch: async () => assert.fail(),
    start: async () => assert.fail(),
    observed: async () => assert.fail(),
    destroy: async () => assert.fail(),
  };

  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.Conflict);

  const verified = openController({ ...lifecycle, confirmsVacancy: async () => true });

  assert.equal(await verified.release({ ...target, isLaunchBound: false }), HttpStatusCode.Conflict);
  assert.equal(await verified.release(target), HttpStatusCode.Gone);
  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.Gone);
});

void test('deletion releases only its own generation after the original provider confirms retirement', async () => {
  const { allocation, openController } = createNativeFixture();
  const target = { generation: 1, isLaunchBound: true };
  const providerScope = 'a'.repeat(DIGEST_CHARACTERS);
  const lifecycle: ControllerLifecycle = {
    providerScope,
    confirmsVacancy: async () => false,
    ownsLegacyGuest: async () => false,
    release: async () => assert.fail('A deleted machine cannot run a second shutdown'),
    touch: async () => assert.fail(),
    start: async () => assert.fail(),
    observed: async () => assert.fail(),
    destroy: async () => false,
  };

  await allocation.save({ generation: target.generation, providerScope, state: AllocationPhase.Active });
  const changed = openController({ ...lifecycle, providerScope: 'b'.repeat(DIGEST_CHARACTERS) });

  assert.equal(await changed.destroy(), HttpStatusCode.Conflict);
  assert.equal(await openController(lifecycle).destroy(), HttpStatusCode.Accepted);
  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.Accepted);

  const completed = openController({ ...lifecycle, destroy: async () => true });

  assert.equal(await completed.destroy(), HttpStatusCode.NoContent);
  assert.equal(await changed.release(target), HttpStatusCode.Conflict);
  assert.equal(await openController(lifecycle).release(target), HttpStatusCode.NoContent);
  assert.equal(
    await openController(lifecycle).release({ ...target, generation: target.generation + 1 }),
    HttpStatusCode.Conflict,
  );
});
