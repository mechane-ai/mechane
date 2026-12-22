import { catalog, EXO_WAKE_SHORT_GRANT_DAYS, KeyUnrecognized, TokenPrefix } from '@mechane/protocol';
import { exoWakeEventId } from '../../managed/event-log/exo-wake.ts';
import { createAuthToken, hashAuthToken } from '../auth/secrets.ts';
import type { AuthCaller } from '../types.ts';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

function sessionPrincipal(caller: AuthCaller): string {
  if (caller.authKind !== 'session') throw new KeyUnrecognized({});

  return caller.principalId;
}

export function createExoWakeOperations(services: ConfigurationOperationsInput) {
  const wakes = services.store.managed.exoWakes;

  return {
    listExoWakes: validatedOperation({
      operation: catalog.listExoWakes,
      run: async ({ input, caller }) => {
        const principalId = sessionPrincipal(caller);
        const items = await wakes.list({ ...input, principalId });

        return { items };
      },
    }),
    issueExoWake: validatedOperation({
      operation: catalog.issueExoWake,
      run: async ({ input, caller }) => {
        const principalId = sessionPrincipal(caller);
        const grantId = crypto.randomUUID();
        const credential = createAuthToken(TokenPrefix.ExoWake);
        const grantDays = input.grantDays ?? EXO_WAKE_SHORT_GRANT_DAYS;

        const expiresAt = await wakes.issue({
          ...input,
          grantId,
          grantDays,
          tokenHash: hashAuthToken(credential),
          principalId,
        });

        return { grant_id: grantId, credential, expires_at: expiresAt, grant_days: grantDays };
      },
    }),
    revokeExoWake: validatedOperation({
      operation: catalog.revokeExoWake,
      run: async ({ input, caller }) => {
        const principalId = sessionPrincipal(caller);
        const isRevoked = await wakes.revoke({ ...input, principalId });

        return { revoked: isRevoked };
      },
    }),
    configureExoRuns: validatedOperation({
      operation: catalog.configureExoRuns,
      run: async ({ input, caller }) => {
        const principal = requireAuthenticated(caller);

        await wakes.configureSealedRuns({
          ...input,
          principalId: principal.principalId,
          credentialId: principal.keyId,
        });

        return { enabled: input.isEnabled };
      },
    }),
    ...requestOperations(services),
    ...deliveryOperations(services),
  };
}

function requestOperations({ store }: ConfigurationOperationsInput) {
  const requests = store.managed.exoWakeRequests;

  return {
    requestExoWake: validatedOperation({
      operation: catalog.requestExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'key') {
          throw new KeyUnrecognized({});
        }

        const requestId = crypto.randomUUID();

        return await requests.create({ ...input, requestId, principalId: caller.principalId, keyId: caller.keyId });
      },
    }),
    getExoWakeRequest: validatedOperation({
      operation: catalog.getExoWakeRequest,
      run: async ({ input, caller }) => {
        const principal = requireAuthenticated(caller);

        return await requests.read({ ...input, principalId: principal.principalId });
      },
    }),
    approveExoWakeRequest: validatedOperation({
      operation: catalog.approveExoWakeRequest,
      run: async ({ input, caller }) => {
        const principalId = sessionPrincipal(caller);

        return await requests.approve({ ...input, principalId });
      },
    }),
  };
}

function deliveryOperations({ store, deliverExoWake }: ConfigurationOperationsInput) {
  const wakes = store.managed.exoWakes;

  return {
    retireExoPairing: validatedOperation({
      operation: catalog.retireExoPairing,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'exo_wake') throw new KeyUnrecognized({});

        await wakes.retire({ ...input, tokenHash: caller.tokenHash });

        return { revoked: true };
      },
    }),
    inspectExoWake: validatedOperation({
      operation: catalog.inspectExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'exo_wake') {
          throw new KeyUnrecognized({});
        }

        return await wakes.inspect({ ...input, tokenHash: caller.tokenHash });
      },
    }),
    sendExoWake: validatedOperation({
      operation: catalog.sendExoWake,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'exo_wake') {
          throw new KeyUnrecognized({});
        }

        const delivery = await wakes.reserve({ ...input, tokenHash: caller.tokenHash });

        const receipt = { occurrence_id: input.occurrenceId, grant_id: delivery.grantId };
        const target = { ...delivery, occurrenceId: input.occurrenceId, runId: input.runId };

        if (!delivery.isAdmitted && !(await deliverExoWake(target))) {
          return { ...receipt, status: 'pending' };
        }

        const admissionId = delivery.admissionId ?? (await wakes.acknowledge(target));

        // An idle skill can commit a receipt before a message event is needed.
        const event = delivery.isSkill ? {} : { event_id: await exoWakeEventId(input) };
        return { ...receipt, admission_id: admissionId, ...event, status: 'admitted' };
      },
    }),
  };
}
