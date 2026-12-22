import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { authorized, programAuthor } from './program-access.ts';
import type { ProgramAgent, ProgramSession, ProgramTarget } from './program-access.ts';
import { beginInvocation, finishInvocation, finishLive, listInvocations, pinRevision } from './program-invocations.ts';
import type { Completion, TestInvocation } from './program-invocations.ts';
import { access, configureAuthor, configureExecution } from './program-permissions.ts';
import type { AuthorGrant, ExecutionGrant, LiveRequest, OwnerProgram } from './program-permissions.ts';
import {
  findProgram,
  history,
  listPrograms,
  requireProgram,
  saveDraft,
  selectActive,
  selectedRevision,
} from './program-revisions.ts';
import type { Draft, Selection } from './program-revisions.ts';

type CreateProgramStoreInput = { readonly context: StoreContext; readonly keyring: CredentialKeyring };

export function createProgramStore({ context, keyring }: CreateProgramStoreInput) {
  return {
    author: (target: ProgramSession) => programAuthor({ context, target }),
    access: (target: OwnerProgram) => authorized({ context, target, operation: access }),
    configureAuthor: (target: AuthorGrant) => authorized({ context, target, operation: configureAuthor }),
    configureExecution: (target: ExecutionGrant) => authorized({ context, target, operation: configureExecution }),
    list: (target: ProgramAgent) =>
      authorized({ context, target, operation: (input) => listPrograms({ ...input, name: null }) }),
    prepare: (target: ProgramTarget) => authorized({ context, target, authorAccess: 'edit', operation: findProgram }),
    show: (target: ProgramTarget) => authorized({ context, target, authorAccess: 'edit', operation: requireProgram }),
    save: (target: Draft) => authorized({ context, target, authorAccess: 'edit', operation: saveDraft }),
    revision: (target: Selection) => authorized({ context, target, authorAccess: 'edit', operation: selectedRevision }),
    revisions: (target: ProgramTarget) =>
      authorized({
        context,
        target,
        authorAccess: 'edit',
        operation: (input) => history({ ...input, revision: null }),
      }),
    activate: (target: Selection) =>
      authorized({
        context,
        target,
        authorAccess: 'activate',
        operation: (input) => selectActive({ ...input, revision: target.revision }),
      }),
    disable: (target: ProgramTarget) =>
      authorized({ context, target, operation: (input) => selectActive({ ...input, revision: null }) }),
    ...programRuns({ context, keyring }),
  };
}

function programRuns({ context, keyring }: CreateProgramStoreInput) {
  return {
    pin: (target: LiveRequest) =>
      context.atomic((transaction) => pinRevision({ context: transaction, target, keyring })),
    begin: (target: TestInvocation) =>
      authorized({
        context,
        target,
        authorAccess: 'edit',
        operation: (input) => beginInvocation({ ...input, keyring }),
      }),
    finish: (target: Completion) => {
      if (target.mode === 'live')
        return context.atomic((transaction) => finishLive({ context: transaction, target, keyring }));

      return authorized({
        context,
        target,
        authorAccess: 'edit',
        operation: (input) => finishInvocation({ ...input, keyring }),
      });
    },
    runs: (target: ProgramTarget) => authorized({ context, target, operation: listInvocations }),
  };
}
