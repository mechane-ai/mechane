import { defineDoc, defineDocFamily } from '@earendil-works/pi-durable';
import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { sessionMutationIntent } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { fingerprint } from '../actor/state.ts';
import { assertHeldWorkCancellation } from './held-work-cancellation.ts';
import { ManagedSessionMutation } from './protocol.ts';
import { sessionState } from './scheduler.ts';
import { readManagedSessionState } from './thread-state.ts';

export const SessionMutation = defineDoc({
  kind: 'managed.session-mutation',
  version: 1,
  scope: 'session',
  initial: () => ({ request: '', environmentId: '', digest: '' }),
  checkpointWhen: () => true,
});

const Completed = defineDocFamily({
  kind: 'managed.completed-session-mutation',
  version: 1,
  family: true,
  scope: 'session',
  initial: (_seed: null): { readonly digest: string; readonly status: string | null } => ({ digest: '', status: null }),
  checkpointWhen: () => true,
});

export function lifecycleRequest(raw: string) {
  const value: unknown = JSON.parse(raw);

  return Schema.decodeUnknownSync(ManagedSessionMutation)(value);
}

export async function prepareSessionMutation(transaction: Tx, input: ManagedSessionMutation) {
  const intent = sessionMutationIntent({ mutation: input });
  const digest = await fingerprint(intent);
  const completed = await transaction.doc(Completed, input.mutationId, null);

  if (completed.digest !== '') {
    if (completed.digest !== digest) {
      failManagedRequest(HttpStatusCode.Conflict, 'Mutation identity has different content');
    }

    return { isCompleted: true, environmentId: '', status: completed.status, changes: input.changes } as const;
  }

  const state = await sessionState(transaction, input.sessionId);
  const mutation = await transaction.doc(SessionMutation);

  if (state.mutationId !== null) {
    if (state.mutationId !== input.mutationId || mutation.digest !== digest) {
      failManagedRequest(HttpStatusCode.Conflict, 'Another session mutation is pending');
    }

    // An unresolved write still needs the key that authorized its original request.
    const { changes } = lifecycleRequest(mutation.request);

    return { isCompleted: false, environmentId: mutation.environmentId, changes } as const;
  }

  const activity = await readManagedSessionState(transaction, input.sessionId);

  if (input.kind === 'update' && (state.isArchived || activity.status === 'terminated')) {
    failManagedRequest(HttpStatusCode.BadRequest, 'Cannot update a terminated session');
  }

  if (input.kind === 'cancel-held') {
    await assertHeldWorkCancellation({ transaction, input, state });
  } else if (
    activity.status === 'running' &&
    (input.kind !== 'update' || Object.hasOwn(input.changes ?? {}, 'agent'))
  ) {
    failManagedRequest(HttpStatusCode.BadRequest, 'Interrupt the running session first');
  }

  state.mutationId = input.mutationId;
  mutation.request = JSON.stringify(input);
  mutation.environmentId = state.environmentId;
  mutation.digest = digest;

  return { isCompleted: false, environmentId: mutation.environmentId, changes: input.changes } as const;
}

export async function releaseSessionMutation(
  transaction: Tx,
  input: ManagedSessionMutation,
  result: { readonly isApplied: false } | { readonly isApplied: true; readonly status: string | null },
): Promise<void> {
  if (result.isApplied) {
    const completed = await transaction.doc(Completed, input.mutationId, null);
    const mutation = await transaction.doc(SessionMutation);
    completed.digest = mutation.digest;
    completed.status = result.status;
  }

  await transaction.retireDoc(SessionMutation);
}
