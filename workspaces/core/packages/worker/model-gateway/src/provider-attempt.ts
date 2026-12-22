import type { AssistantMessage } from '@earendil-works/pi-ai';
import { ProviderDispatchRefused } from '@mechane/authority-store';
import { HttpMethod } from '@mechane/records';
import { Schema } from 'effect';
import { isDeepStrictEqual } from 'node:util';
import { gatewayEndpoint } from './gateway-address.ts';
import { resolveGatewayCredential } from './gateway-credentials.ts';
import { charge } from './gateway.ts';
import type { RawUsage } from './gateway.ts';
import { rejectRedirect } from './http.ts';
import { modelErrorSignal, ModelRejection, transientRejection } from './model-error.ts';
import type { ModelOffer } from './offers.ts';
import { fundProviderRequest, providerRefusal, providerSignal } from './provider-funding.ts';
import { persistUsage, releaseUnsent } from './provider-receipts.ts';
import { matchesRequest, requestHeaders, resourceUrl } from './provider-request.ts';
import { observeProviderResponse, safeFailureReason } from './provider-response.ts';
import type { Attempt, ManagedExecution, ManagedRequest, ModelReservation } from './provider-types.ts';

const RECEIPT_GRACE_MS = 60_000;
export const MANAGED_MODEL_TIMEOUT_MS = 180_000;

class ModelCompletionFailure extends Error {
  readonly retryable = false;
}

type AttemptInput = {
  readonly owner: ManagedRequest;
  readonly execution: ManagedExecution;
  readonly reservation?: ModelReservation | undefined;
  readonly offer: ModelOffer;
  readonly signal?: AbortSignal | undefined;
};

function requireOwner(expected: ManagedExecution, actual: ManagedExecution): void {
  if (!isDeepStrictEqual(expected, actual)) {
    throw new Error('The active conversation changed before model dispatch');
  }
}

function initialAttempt() {
  const state: {
    delivery: 'unsent' | 'unconfirmed' | 'rejected';
    usage: RawUsage | null;
    error: string | undefined;
    wasUsed: boolean;
    isFinished: boolean;
    span: Awaited<ReturnType<ManagedRequest['beginModelSpan']>> | undefined;
    identity: Attempt | null;
  } = {
    wasUsed: false,
    delivery: 'unsent',
    isFinished: false,
    span: undefined,
    usage: null,
    identity: null,
    error: undefined,
  };

  return state;
}

type CompleteInput = Pick<AttemptInput, 'owner' | 'offer' | 'reservation'> & {
  readonly state: ReturnType<typeof initialAttempt>;
  readonly message: AssistantMessage | undefined;
};

async function complete({ owner, offer, reservation, state, message }: CompleteInput): Promise<void> {
  try {
    if (state.delivery !== 'unsent' && state.identity !== null) {
      await persistUsage({ owner, identity: state.identity, offer, usage: state.usage });

      if (
        state.delivery === 'rejected' &&
        state.usage === null &&
        (transientRejection(state.error) || state.error === ModelRejection.Overflow)
      ) {
        await reservation?.confirmRejection();
      }
    }
  } catch (error) {
    await state.span?.finish({ isError: true, usage: state.usage, errorDetail: state.error });

    throw error;
  }

  if (message === undefined || state.usage === null) {
    await state.span?.finish({ isError: true, usage: state.usage, errorDetail: state.error });

    return;
  }

  await state.span?.finish({ isError: false, usage: state.usage, message });
}

type DispatchInput = {
  readonly identity: Attempt;
  readonly init: RequestInit;
  readonly deadlineMs: number | undefined;
};

export function managedAttempt({ owner, execution, offer, signal, reservation }: AttemptInput) {
  const scope = {
    id: reservation?.id ?? crypto.randomUUID(),
    workspaceId: owner.workspaceId,
    mechId: execution.runtimeMechId,
  };
  const state = initialAttempt();

  const expectedUrl = gatewayEndpoint(owner.configuration, offer.protocol);

  async function verifyOwner(): Promise<void> {
    try {
      requireOwner(execution, await owner.current());
    } catch (error) {
      state.error = 'The model request was superseded before dispatch';

      throw error;
    }
  }

  async function resolveCredential(): Promise<string> {
    try {
      return await resolveGatewayCredential({ ...owner, execution, signal });
    } catch (error) {
      state.error = 'gateway_credential_failed';

      throw error;
    }
  }

  function checkDispatch({ init, deadlineMs }: Pick<DispatchInput, 'init' | 'deadlineMs'>): void {
    init.signal?.throwIfAborted();

    if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
      state.error = ModelRejection.SealedRun;

      throw new Error(state.error);
    }
  }

  async function prepareDispatch({ init, deadlineMs }: Pick<DispatchInput, 'init' | 'deadlineMs'>): Promise<Headers> {
    await verifyOwner();

    const credential = await resolveCredential();
    const headers = requestHeaders(init, offer, owner.configuration, credential);

    await verifyOwner();
    checkDispatch({ init, deadlineMs });

    state.span = await owner.beginModelSpan(execution, scope.id, signal);

    if (state.span === null) {
      throw new Error('The model request is on hold');
    }

    await verifyOwner();
    checkDispatch({ init, deadlineMs });

    return headers;
  }

  async function authorize({ identity, init, deadlineMs }: DispatchInput): Promise<Headers> {
    try {
      const headers = await prepareDispatch({ init, deadlineMs });

      const marked = await owner.withControl((store) =>
        store.markProviderAttemptDispatched({
          ...identity,
          usageTimeoutMs: MANAGED_MODEL_TIMEOUT_MS + RECEIPT_GRACE_MS,
        }),
      );

      if (marked.wasMarked) {
        return headers;
      }
    } catch (error) {
      if (Schema.is(ProviderDispatchRefused)(error)) {
        state.error = providerRefusal({ reason: error.reason, deadlineMs });
      }

      state.error ??= 'model_dispatch_failed';
      // The marker may have committed, but this attempt has not entered fetch.
      await releaseUnsent(owner, identity);

      throw error;
    }

    state.error = 'model_dispatch_failed';

    await owner.journal.discard(scope.id);

    throw new Error('The upstream dispatch already has an uncertain receipt');
  }

  const trustedFetch: typeof fetch = async (resource, init) => {
    if (state.wasUsed) {
      throw new Error('A provider attempt may dispatch only one request');
    }

    state.wasUsed = true;

    const url = new URL(resourceUrl(resource));

    if (url.href !== expectedUrl.href || init?.method?.toUpperCase() !== HttpMethod.Post) {
      throw new Error('The provider request is outside the configured endpoint');
    }

    if (typeof init.body !== 'string' || !matchesRequest(init.body, offer, execution)) {
      state.error = 'The gateway request did not match the session model settings';

      throw new Error(state.error);
    }

    const funding = await fundProviderRequest({ owner, execution, offer, body: init.body, scope, verifyOwner }).catch(
      (error: unknown) => {
        state.error ??= 'model_reservation_failed';

        throw error;
      },
    );

    if (typeof funding === 'string') {
      state.error = funding;

      throw new Error(funding);
    }

    const { requestFingerprint, body, deadlineMs } = funding;
    const identity = { ...scope, requestFingerprint };
    state.identity = identity;

    const headers = await authorize({ identity, init, deadlineMs });

    try {
      checkDispatch({ init, deadlineMs });
    } catch (error) {
      state.error ??= 'model_dispatch_failed';
      await releaseUnsent(owner, identity);

      throw error;
    }

    const requestSignal = providerSignal({ signal: init.signal, deadlineMs, limitMs: MANAGED_MODEL_TIMEOUT_MS });

    state.delivery = 'unconfirmed';
    const response = await fetch(resource, { ...init, body, headers, redirect: 'manual', signal: requestSignal });

    await rejectRedirect(response);

    return observeProviderResponse(response, offer, execution, {
      rejected: (reason) => {
        state.delivery = 'rejected';
        state.error = reason;
      },
      recordUsage: (usage) => {
        state.usage = usage;
      },
      onViolation: (reason) => {
        state.usage = null;
        state.error = reason;
      },
    });
  };

  async function finish(message?: AssistantMessage, failure?: AssistantMessage): Promise<void> {
    if (state.isFinished) {
      return;
    }

    state.isFinished = true;

    if (message === undefined && state.delivery === 'unconfirmed') {
      state.error ??= 'model_delivery_unconfirmed';
    }

    if (failure !== undefined) {
      state.error = safeFailureReason(state.error, failure, offer.contextWindowTokens);
    }

    try {
      await complete({ owner, offer, reservation, state, message });
    } catch (error) {
      // A receipt or span transport failure must not prompt Pi to repeat a paid model request.
      throw new ModelCompletionFailure('The model completion could not be confirmed', { cause: error });
    }
  }

  return {
    fetch: trustedFetch,
    reason: () => modelErrorSignal(state.error),
    measured: () => charge(offer, state.usage) !== null,
    isHeld: () => state.span === null,
    finish,
  };
}
