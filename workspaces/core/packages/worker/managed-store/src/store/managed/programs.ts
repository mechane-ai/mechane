import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { authorized, programAuthor } from './program-access.ts';
import type { LiveProgram, ProgramAgent, ProgramSession, ProgramTarget } from './program-access.ts';
import { beginInvocation, finishInvocation, listInvocations, pinRevision } from './program-invocations.ts';
import type { Completion, Invocation } from './program-invocations.ts';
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
    list: (target: ProgramAgent) =>
      authorized({ context, target, operation: (input) => listPrograms({ ...input, name: null }) }),
    prepare: (target: ProgramTarget) => authorized({ context, target, operation: findProgram }),
    show: (target: ProgramTarget) => authorized({ context, target, operation: requireProgram }),
    save: (target: Draft) => authorized({ context, target, operation: saveDraft }),
    revision: (target: Selection) => authorized({ context, target, operation: selectedRevision }),
    revisions: (target: ProgramTarget) =>
      authorized({ context, target, operation: (input) => history({ ...input, revision: null }) }),
    activate: (target: Selection) =>
      authorized({ context, target, operation: (input) => selectActive({ ...input, revision: target.revision }) }),
    disable: (target: ProgramTarget) =>
      authorized({ context, target, operation: (input) => selectActive({ ...input, revision: null }) }),
    pin: (target: LiveProgram) => authorized({ context, target, operation: pinRevision }),
    begin: (target: Invocation) =>
      authorized({ context, target, operation: (input) => beginInvocation({ ...input, keyring }) }),
    finish: (target: Completion) =>
      authorized({ context, target, operation: (input) => finishInvocation({ ...input, keyring }) }),
    runs: (target: ProgramTarget) => authorized({ context, target, operation: listInvocations }),
  };
}
