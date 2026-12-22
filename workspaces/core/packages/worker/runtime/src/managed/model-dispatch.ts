import { BACKGROUND_CONTEXT as context, withAbortSignal } from '@earendil-works/chord/context';
import { ProviderDoc } from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';
import { createManagedModels } from '@mechane/model-gateway';
import type { BeginManagedModelSpan, ManagedExecution, ManagedRequest, ProviderJournal } from '@mechane/model-gateway';
import type { RuntimeConfiguration } from '../config.ts';
import type { createExecutionGate } from './execution-gate.ts';
import { activeModelTask, prepareNativeAttempt } from './model-request.ts';
import { hydrateNativeCompaction } from './native-compaction.ts';
import { waitForNativeDispatch } from './native-dispatch.ts';
import type { DispatchControl } from './native-dispatch.ts';
import { managedOutcomeConversation } from './outcomes.ts';
import { Sessions, sessionState, Slot } from './scheduler.ts';
import { resolveManagedWebServerTools } from './tools/web-server-tools.ts';
import type { ManagedWebSettings } from './tools/web-settings.ts';

export async function currentExecution(harness: Harness, web: ManagedWebSettings): Promise<ManagedExecution> {
  return await harness.commit(async (transaction) => {
    const slot = await transaction.doc(Slot);

    if (slot.owner === null) {
      throw new Error('No session owns the execution slot');
    }

    const state = await sessionState(transaction, slot.owner);

    if (state.exoFinishResultId !== undefined) {
      throw new Error('The sealed exo run has finished');
    }

    if (state.activeEvent === null || state.activation === null || state.conversation === null) {
      throw new Error('No active execution owns the conversation');
    }

    if (state.interrupt !== null || state.waiting !== null || state.isArchived) {
      throw new Error('The active session cannot dispatch');
    }

    const conversationId = await managedOutcomeConversation(transaction, state);
    const native = await transaction.doc(ProviderDoc, conversationId);
    let webTools: ReadonlyArray<Readonly<Record<string, unknown>>> = [];

    if (conversationId === state.conversation) {
      webTools = resolveManagedWebServerTools(state.tools, web);
    }

    return {
      runtimeMechId: state.runtimeMechId,
      isUnbudgeted: state.isUnbudgeted === true,
      hasMcpTools: state.mcpDescriptors !== '[]',
      sessionId: state.publicSessionId,
      threadId: state.threadId,
      eventId: state.activeEvent,
      nativeTaskId: await activeModelTask(transaction, conversationId),
      epoch: slot.epoch,
      model: state.model,
      speed: state.speed,
      effort: state.effort ?? undefined,
      activationId: state.activation,
      providerSessionId: native.sessionId,
      webTools,
    };
  }, context);
}

export function admittedModelSpan(dispatch: DispatchControl, begin: BeginManagedModelSpan): BeginManagedModelSpan {
  return async (execution, attemptId, signal) => {
    const local: { span: Awaited<ReturnType<BeginManagedModelSpan>> } = { span: null };

    try {
      return await dispatch.withDispatchAdmission(async () => {
        local.span = await begin(execution, attemptId, signal);

        return local.span;
      });
    } catch (error) {
      // Pi can persist the start before the control transaction loses its acknowledgement.
      await local.span?.finish({ isError: true, usage: null });

      throw error;
    }
  };
}

type ModelRequest = {
  readonly harness: Harness;
  readonly web: ManagedWebSettings;
  readonly localId: string;
  readonly wake: () => void;
  readonly isDispatchHeld: () => Promise<boolean>;
  readonly identity: ReturnType<typeof createExecutionGate>;
  readonly providerSessionId: string;
  readonly signal: AbortSignal | undefined;
  readonly run: (current: () => Promise<ManagedExecution>, signal: AbortSignal) => Promise<void | null>;
};

export async function dispatchModel(input: ModelRequest): Promise<void> {
  const { harness, web, identity, localId, providerSessionId, signal, wake, run } = input;
  const call = { sessionId: localId, kind: 'none' as const };
  const requestContext = signal === undefined ? context : withAbortSignal(signal, context);
  const original = await harness.snapshot(Sessions, localId, requestContext);

  await waitForNativeDispatch(
    { harness, call, wake, context: requestContext, exclusive: identity.run },
    async (requestSignal) => {
      if (await input.isDispatchHeld()) {
        return null;
      }

      const start = await currentExecution(harness, web);
      const epoch = await identity.currentEpoch();

      if (providerSessionId !== start.providerSessionId || original?.activation !== start.activationId) {
        throw new Error('The model request belongs to another conversation');
      }

      async function current(): Promise<ManagedExecution> {
        requestSignal.throwIfAborted();

        const owner = await currentExecution(harness, web);
        const originChanged = owner.epoch !== start.epoch || owner.activationId !== start.activationId;

        if (
          originChanged ||
          owner.providerSessionId !== providerSessionId ||
          (await identity.currentEpoch()) !== epoch
        ) {
          throw new Error('The model request lost its execution slot');
        }

        return { ...owner, epoch };
      }

      return await run(current, requestSignal);
    },
  );
}

type SessionModels = {
  readonly journal: ProviderJournal;
  readonly harness: () => Harness;
  readonly dispatch: Pick<DispatchControl, 'isDispatchHeld'>;
  readonly identity: ReturnType<typeof createExecutionGate>;
  readonly beginModelSpan: BeginManagedModelSpan;
  readonly options: {
    readonly configuration: Pick<RuntimeConfiguration, 'managedWeb' | 'model'>;
    readonly scope: { readonly workspaceId: string };
    readonly localId: string;
    readonly withControl: ManagedRequest['withControl'];
    readonly wake: () => void;
  };
};

export function sessionModels({ harness, options, dispatch, identity, beginModelSpan, journal }: SessionModels) {
  return createManagedModels({
    journal,
    configuration: options.configuration,
    workspaceId: options.scope.workspaceId,
    withControl: options.withControl,
    beginModelSpan,
    prepareAttempt: (execution) => prepareNativeAttempt(harness(), options, execution),
    hydrateCompaction: (input) => hydrateNativeCompaction(harness(), input, context),
    withRequest: (providerSessionId, signal, run) =>
      dispatchModel({
        harness: harness(),
        web: options.configuration.managedWeb,
        localId: options.localId,
        wake: options.wake,
        isDispatchHeld: dispatch.isDispatchHeld,
        identity,
        providerSessionId,
        signal,
        run,
      }),
  });
}
