import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { Effect } from 'effect';
import { withWorkspace } from '../with-workspace.ts';

type SealedCommand = 'session sealed-grant' | 'session sealed-revoke';
type SealedAccess<Name extends SealedCommand> = RunInput<Name> & { readonly isEnabled: boolean };

export const runSealedAccess = Effect.fn('runSealedAccess')(function* <Name extends SealedCommand>({
  input,
  isEnabled,
  ...workspace
}: SealedAccess<Name>): Effect.fn.Return<CommandResult<Name>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'configureExoRuns', credential: token, input: { ...input, workspaceId, isEnabled } }),
  });

  if (result.isEnabled) {
    return { result, lines: [`Allowed paid sealed exo runs for grant ${input.grantId}`] };
  }

  return { result, lines: [`Blocked sealed exo runs for grant ${input.grantId}`] };
});
