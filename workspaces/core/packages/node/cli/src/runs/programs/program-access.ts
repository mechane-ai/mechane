import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { Effect } from 'effect';
import { documentRun } from '../document-run.ts';
import { withWorkspace } from '../with-workspace.ts';

const getProgramAccess = Effect.fn('getProgramAccess')(function* ({
  input,
  ...workspace
}: RunInput<'program access'>): Effect.fn.Return<CommandResult<'program access'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'getProgramAccess', credential: token, input: { ...input, workspaceId } }),
  });

  const lines = ['Configured program permissions'];

  for (const { sessionId, canActivate } of result.authors) {
    if (canActivate) {
      lines.push(`Author and activate  ${sessionId}`);
    } else {
      lines.push(`Author  ${sessionId}`);
    }
  }

  for (const { sessionId, grantId } of result.executions) {
    lines.push(`Execution  ${sessionId}  grant ${grantId}`);
  }

  if (lines.length === 1) {
    lines.push('None');
  }

  return { result, lines };
});

type PermissionCommand = 'program grant' | 'program revoke';
type ChangePermission<Name extends PermissionCommand> = RunInput<Name> & { readonly isEnabled: boolean };

const changePermission = Effect.fn('changePermission')(function* <Name extends PermissionCommand>({
  isEnabled,
  input,
  ...workspace
}: ChangePermission<Name>): Effect.fn.Return<CommandResult<Name>, RunFailure> {
  const { agentId, name, grantId, sessionId } = input;
  const canActivate = 'canActivate' in input && input.canActivate;

  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) => {
      const target = { workspaceId, agentId, name, isEnabled };

      if (sessionId !== undefined) {
        return workspace.call({
          name: 'configureProgramAuthor',
          credential: token,
          input: { ...target, sessionId, canActivate },
        });
      }

      return workspace.call({ name: 'configureProgramExecution', credential: token, input: { ...target, grantId } });
    },
  });

  if (result.isEnabled) {
    return { result, lines: [`Granted access to ${name}`] };
  }

  return { result, lines: [`Revoked access to ${name}`] };
});

export const PROGRAM_ACCESS_RUNS = {
  'program access': documentRun({ run: getProgramAccess }),
  'program grant': documentRun<'program grant'>({
    run: (request) => changePermission({ ...request, isEnabled: true }),
  }),
  'program revoke': documentRun<'program revoke'>({
    run: (request) => changePermission({ ...request, isEnabled: false }),
  }),
} as const;
