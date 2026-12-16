import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { WorkspaceDispatch } from '@mechane/protocol';
import { Effect, Option } from 'effect';
import { withWorkspace } from '../with-workspace.ts';

type Change = RunInput<'workspace dispatch hold'> | RunInput<'workspace dispatch resume'>;
type DispatchResult = { readonly lines: ReadonlyArray<string>; readonly result: WorkspaceDispatch };

function describeDispatch({ hold }: WorkspaceDispatch): string {
  if (Option.isNone(hold)) {
    return 'Installed session dispatch is open';
  }

  const { allowedSessionId } = hold.value;

  if (Option.isSome(allowedSessionId)) {
    return `Installed session dispatch is held except for ${allowedSessionId.value}`;
  }

  return 'Installed session dispatch is held for all sessions';
}

export const showDispatch = Effect.fn('showDispatch')(function* (
  request: RunInput<'workspace dispatch show'>,
): Effect.fn.Return<CommandResult<'workspace dispatch show'>, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({ name: 'showWorkspaceDispatch', input: { workspaceId }, credential: token }),
  });

  return { lines: [describeDispatch(result)], result };
});

const setDispatch = Effect.fn('setDispatch')(function* (
  request: Change,
  hold: WorkspaceDispatch['hold'],
): Effect.fn.Return<DispatchResult, RunFailure> {
  const result = yield* withWorkspace({
    ...request,
    use: ({ token, workspaceId }) =>
      request.call({ name: 'setWorkspaceDispatch', input: { workspaceId, hold }, credential: token }),
  });

  return { lines: [describeDispatch(result)], result };
});

export const holdDispatch = Effect.fn('holdDispatch')(function* (
  request: RunInput<'workspace dispatch hold'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  const allowedSessionId = Option.fromUndefinedOr(request.input.allowedSessionId);

  return yield* setDispatch(request, Option.some({ allowedSessionId }));
});

export const resumeDispatch = Effect.fn('resumeDispatch')(function* (
  request: RunInput<'workspace dispatch resume'>,
): Effect.fn.Return<DispatchResult, RunFailure> {
  return yield* setDispatch(request, Option.none());
});
