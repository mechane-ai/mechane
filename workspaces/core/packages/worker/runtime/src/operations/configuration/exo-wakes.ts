import { catalog, KeyUnrecognized } from '@mechane/protocol';
import { createAuthToken, hashAuthToken } from '../auth/secrets.ts';
import { validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

export function createExoWakeOperations({ store, deliverExoWake }: ConfigurationOperationsInput) {
  const wakes = store.managed.exoWakes;

  return {
    listExoWakes: validatedOperation({
      operation: catalog.listExoWakes,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        const items = await wakes.list({ ...input, principalId: caller.principalId });

        return { items };
      },
    }),
    issueExoWake: validatedOperation({
      operation: catalog.issueExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        const grantId = crypto.randomUUID();
        const credential = createAuthToken('mechane_wake_');

        const expiresAt = await wakes.issue({
          ...input,
          grantId,
          tokenHash: hashAuthToken(credential),
          principalId: caller.principalId,
        });

        return { grant_id: grantId, credential, expires_at: expiresAt };
      },
    }),
    revokeExoWake: validatedOperation({
      operation: catalog.revokeExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        const isRevoked = await wakes.revoke({ ...input, principalId: caller.principalId });

        return { revoked: isRevoked };
      },
    }),
    sendExoWake: validatedOperation({
      operation: catalog.sendExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'exo_wake') {
          throw new KeyUnrecognized({});
        }

        const delivery = await wakes.reserve({ ...input, tokenHash: caller.tokenHash });

        if (delivery.isAdmitted) {
          return { occurrence_id: input.occurrenceId, status: 'admitted' };
        }

        const target = { ...delivery, occurrenceId: input.occurrenceId, runId: input.runId };
        const isAdmitted = await deliverExoWake(target);

        if (!isAdmitted) {
          return { occurrence_id: input.occurrenceId, status: 'pending' };
        }

        await wakes.acknowledge(target);

        return { occurrence_id: input.occurrenceId, status: 'admitted' };
      },
    }),
  };
}
