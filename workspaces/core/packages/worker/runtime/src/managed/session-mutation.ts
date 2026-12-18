import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness, Session, Tx } from '@earendil-works/pi-durable';
import { ManagedStoreError } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import { ManagedRuntimeError } from '@mechane/model-gateway';
import { Schema } from 'effect';
import { transition } from './lifecycle.ts';
import { ManagedWireObject } from './protocol.ts';
import type { ManagedSessionMutation } from './protocol.ts';
import { enqueue, sessionState } from './scheduler.ts';
import { prepareSessionMutation, releaseSessionMutation } from './session-lifecycle-records.ts';
import type { ManagedSessionReader } from './session-reader.ts';
import type { SessionMeta } from './store/session-meta.ts';
import { abortRetiredFocus, retireManagedFocus } from './thread-retirement.ts';

type ManagedStore = ControlStore['managed'];
type LifecycleStore = {
  readonly managed: {
    readonly sessions: Pick<ManagedStore['sessions'], 'applyMutation'>;
    readonly worker: {
      readonly environments: Pick<ManagedStore['worker']['environments'], 'isInstalled'>;
      readonly allocations: Pick<ManagedStore['worker']['allocations'], 'status'>;
    };
  };
};

export type MutationOptions = {
  readonly harness: Pick<Session, 'commit'>;
  readonly workspaceId: string;
  readonly withControl: <T>(operation: (store: LifecycleStore) => Promise<T>) => Promise<T>;
  readonly forwardMetadata: ReadonlyArray<string>;
  readonly validateBudgetModels: (agent: ManagedWireObject) => void;
};

type ArmRecovery = () => Promise<() => Promise<void>>;
type ApplySessionMutationInput = {
  readonly options: MutationOptions;
  readonly input: ManagedSessionMutation;
  readonly arm?: ArmRecovery | undefined;
};

type CancellationHost = Omit<MutationOptions, 'harness' | 'workspaceId'> & {
  readonly withReader: <T>(
    row: SessionMeta,
    read: (reader: Pick<ManagedSessionReader, 'harness'>) => Promise<T>,
  ) => Promise<T>;
  readonly arm: ArmRecovery;
  readonly openEngine: (row: SessionMeta) => Promise<{ readonly harness: Harness }>;
  readonly schedulePump: () => void;
};

type ServeHeldCancellationInput = {
  readonly host: CancellationHost;
  readonly row: SessionMeta;
  readonly input: ManagedSessionMutation;
};

export async function serveHeldCancellation({ host, row, input }: ServeHeldCancellationInput): Promise<Response> {
  const workspaceId = row.scope.workspaceId;
  const result = await host.withReader(row, ({ harness }) =>
    cancelHeldWork({ options: { ...host, workspaceId, harness }, input, arm: host.arm }),
  );

  const engine = await host.openEngine(row);
  await abortRetiredFocus(engine.harness);
  host.schedulePump();

  return Response.json(result);
}

type ReleaseRefusedMutationInput = { readonly transaction: Tx; readonly input: ManagedSessionMutation };

async function releaseRefusedMutation({ transaction, input }: ReleaseRefusedMutationInput) {
  const state = await sessionState(transaction, input.sessionId);

  if (state.mutationId !== input.mutationId) {
    return;
  }

  state.mutationId = null;

  await releaseSessionMutation(transaction, input, { isApplied: false });

  if (state.status === 'running' && input.kind !== 'cancel-held') {
    await enqueue(transaction, input.sessionId);
  }
}

export async function applySessionMutation({ options, input, arm }: ApplySessionMutationInput) {
  const { harness } = options;
  const prepared = await harness.commit(async (transaction) => {
    const receipt = await prepareSessionMutation(transaction, input);

    // Arm before publishing the fence. A stale review cannot start a recovery pump.
    const restore = receipt.isCompleted ? undefined : await arm?.();

    return { ...receipt, restore };
  }, BACKGROUND_CONTEXT);
  const scope = { workspaceId: options.workspaceId, principalId: input.principalId, isAdmin: input.isAdmin };

  const operation = {
    id: input.sessionId,
    mutationId: input.mutationId,
    kind: input.kind,
    scope,
    changes: prepared.changes ?? {},
    validateBudgetModels: options.validateBudgetModels,
    forwardMetadata: options.forwardMetadata,
  };

  const response = await options
    .withControl((store) => store.managed.sessions.applyMutation(operation))
    .catch(async (error: unknown) => {
      if (error instanceof ManagedStoreError || error instanceof ManagedRuntimeError) {
        if (!prepared.isCompleted) {
          await harness.commit((transaction) => releaseRefusedMutation({ transaction, input }), BACKGROUND_CONTEXT);
          await prepared.restore?.();
        }

        throw new ManagedRuntimeError({ status: error.status, message: error.message });
      }

      throw error;
    });

  const document = Schema.decodeUnknownSync(ManagedWireObject)(response.document);

  return { prepared, document };
}

export async function cancelHeldWork({ options, input, arm }: ApplySessionMutationInput): Promise<ManagedWireObject> {
  if (input.kind !== 'cancel-held') {
    throw new Error('Expected a held work cancellation');
  }

  const { prepared, document } = await applySessionMutation({ options, input, arm });
  if (!prepared.isCompleted) {
    await options.harness.commit(async (transaction) => {
      const state = await sessionState(transaction, input.sessionId);
      if (state.mutationId !== input.mutationId) {
        throw new Error('Session mutation lost its execution fence');
      }

      state.mutationId = null;
      await retireManagedFocus(transaction, input.sessionId);
      await transition(transaction, { sessionId: input.sessionId, status: 'terminated' });
      await releaseSessionMutation(transaction, input, { isApplied: true, status: 'terminated' });
    }, BACKGROUND_CONTEXT);
  }

  return document;
}
