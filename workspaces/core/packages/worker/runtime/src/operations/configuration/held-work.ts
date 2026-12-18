import { ManagedStoreError } from '@mechane/control-store';
import { ManagedRuntimeError } from '@mechane/model-gateway';
import { catalog, HeldWorkCancellation, KeyUnrecognized, RequestConflict, ServiceUnavailable } from '@mechane/protocol';
import { HttpStatusCode, Sequence } from '@mechane/records';
import { Option, Schema } from 'effect';
import { createManagedAgentRuntime } from '../../managed/client.ts';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

const encodeCancellation = Schema.encodeSync(HeldWorkCancellation);
const refusalStatuses: ReadonlySet<number> = new Set([
  HttpStatusCode.BadRequest,
  HttpStatusCode.NotFound,
  HttpStatusCode.Conflict,
  HttpStatusCode.Forbidden,
]);

function reportFailure(error: unknown): never {
  if (
    (error instanceof ManagedRuntimeError || error instanceof ManagedStoreError) &&
    refusalStatuses.has(error.status)
  ) {
    throw new RequestConflict({ reason: 'Inspect the held assignment and pending inputs before retrying' });
  }

  throw error;
}

export function createHeldWorkOperations({ store, sessions }: ConfigurationOperationsInput) {
  const dispatch = store.managed.installed.dispatch;

  return {
    inspectHeldWork: validatedOperation({
      operation: catalog.inspectHeldWork,
      run: async ({ input, caller }) => {
        const { principalId } = requireAuthenticated(caller);
        const { workspaceId, ...target } = input;
        const leaseId = Option.getOrNull(target.leaseId);
        const agentId = await dispatch
          .inspectionTarget({ ...target, workspaceId, principalId, leaseId })
          .catch(reportFailure);
        const runtime = createManagedAgentRuntime(sessions, { workspaceId, agentId });
        const review = await runtime.inspectHeldWork({ sessionId: target.sessionId, leaseId }).catch(reportFailure);

        return encodeCancellation({ ...target, ...review, sequence: Sequence.make(review.sequence) });
      },
    }),
    cancelHeldWork: validatedOperation({
      operation: catalog.cancelHeldWork,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'key') {
          throw new KeyUnrecognized({});
        }

        const { principalId, keyId: credentialId } = caller;
        const { workspaceId, sessionId, ...review } = input;
        const changes = { ...review, leaseId: Option.getOrNull(review.leaseId), credentialId };
        const mutationId = `cancel-held:${review.workId}`;
        const target = { workspaceId, sessionId, principalId, mutationId, ...changes };
        const agentId = await dispatch.cancellationTarget(target).catch(reportFailure);
        // Only the inspected actor may confirm the cancellation. Never reopen a missing session.
        const runtime = createManagedAgentRuntime(sessions, { workspaceId, agentId });
        const mutation = { sessionId, mutationId, principalId, isAdmin: true, changes };
        const receipt = await runtime.mutateSession({ ...mutation, kind: 'cancel-held' }).catch(reportFailure);

        if (receipt?.['id'] !== sessionId || receipt['status'] !== 'terminated') {
          throw new ServiceUnavailable({ reason: 'Session termination was not confirmed' });
        }

        return encodeCancellation({ ...review, sessionId });
      },
    }),
  };
}
