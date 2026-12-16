import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { WorkspaceDispatch, WorkspaceDispatchChange } from '@mechane/protocol';
import { DateTime, Effect, Option } from 'effect';
import { withWorkspace } from '../with-workspace.ts';

type SetDispatchInput = {
  readonly request: RunInput<'workspace dispatch hold'> | RunInput<'workspace dispatch resume'>;
  readonly change: WorkspaceDispatchChange;
};
type DispatchResult = CommandResult<'workspace dispatch show'>;
type DispatchResultInput = { readonly result: WorkspaceDispatch };

function describeHold({ hold }: WorkspaceDispatch): string {
  if (Option.isNone(hold)) {
    return 'Installed session dispatch is open';
  }

  const { allowedSessionId } = hold.value;

  if (Option.isSome(allowedSessionId)) {
    return `Installed session dispatch is held except for ${allowedSessionId.value}`;
  }

  return 'Installed session dispatch is held for all sessions';
}

function dispatchResult({ result }: DispatchResultInput): DispatchResult {
  const revision = `Dispatch revision ${result.revision}`;

  if (Option.isNone(result.recovery)) {
    return { lines: [describeHold(result), revision], result };
  }

  const { trustedIssuer, agentIds, since, isPaused } = result.recovery.value;
  const boundary = DateTime.formatIso(since);
  const lines = [
    `Recovery boundary ${boundary}`,
    `Trusted issuer ${trustedIssuer}`,
    `Allowed agents ${agentIds.join(', ')}`,
    revision,
  ];

  if (isPaused) {
    return { lines: ['Recovery paused. All installed sessions are held.', ...lines], result };
  }

  return { lines: ['Recovery active. Only eligible fresh installed sessions may run.', ...lines], result };
}

export const showDispatch = Effect.fn('showDispatch')(function* (
  request: RunInput<'workspace dispatch show'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({ name: 'showWorkspaceDispatch', input: { workspaceId }, credential: token }),
  });

  return dispatchResult({ result });
});

const setDispatch = Effect.fn('setDispatch')(function* ({
  request,
  change,
}: SetDispatchInput): Effect.fn.Return<DispatchResult, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({ name: 'setWorkspaceDispatch', input: { workspaceId, ...change }, credential: token }),
  });

  return dispatchResult({ result });
});

export const holdDispatch = Effect.fn('holdDispatch')(function* (
  request: RunInput<'workspace dispatch hold'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const { allowedSessionId: exception, ...revision } = request.input;
  const allowedSessionId = Option.fromUndefinedOr(exception);
  const hold = Option.some({ allowedSessionId });

  return yield* setDispatch({ request, change: { hold, ...revision } });
});

export const recoverDispatch = Effect.fn('recoverDispatch')(function* (
  request: RunInput<'workspace dispatch recover'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({ name: 'recoverWorkspaceDispatch', input: { workspaceId, ...request.input }, credential: token }),
  });

  return dispatchResult({ result });
});

export const finishDispatchRecovery = Effect.fn('finishDispatchRecovery')(function* (
  request: RunInput<'workspace dispatch finish-recovery'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({
        name: 'finishWorkspaceDispatchRecovery',
        input: { workspaceId, ...request.input },
        credential: token,
      }),
  });

  return dispatchResult({ result });
});

export const resumeDispatch = Effect.fn('resumeDispatch')(function* (
  request: RunInput<'workspace dispatch resume'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const hold: WorkspaceDispatch['hold'] = Option.none();

  return yield* setDispatch({ request, change: { hold, ...request.input } });
});
