import type { ControlStore } from '@mechane/control-store';
import { catalog, KeyUnrecognized, TokenPrefix } from '@mechane/protocol';
import { Redacted } from 'effect';
import { requireIdentityAdmission } from '../auth/admission.ts';
import type { AuthenticationConfiguration } from '../auth/configuration.ts';
import { createAuthToken, createUserCode, hashAuthToken } from '../auth/secrets.ts';
import type { AuthCaller } from '../types.ts';
import { validatedOperation } from '../validated-operation.ts';

type ReviewClientOperationsInput = {
  readonly store: ControlStore;
  readonly authentication: AuthenticationConfiguration;
};

export function createReviewClientOperations({ store, authentication }: ReviewClientOperationsInput) {
  const pairs = store.managed.reviewClientPairs;
  const requests = store.managed.exoWakeRequests;

  async function authenticateReviewer(
    caller: AuthCaller,
    scope: { readonly workspaceId: string; readonly sessionId: string },
  ) {
    if (caller.authKind !== 'review_client') {
      throw new KeyUnrecognized({});
    }

    const { tokenHash, continuationKey } = caller;
    const principalId = await pairs.findReviewer({ ...scope, tokenHash });

    await requireIdentityAdmission({ store, configuration: authentication, principalId });

    return { principalId, tokenHash, continuationKey };
  }

  return {
    startReviewClientPair: validatedOperation({
      operation: catalog.startReviewClientPair,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'key') {
          throw new KeyUnrecognized({});
        }

        const pairId = crypto.randomUUID();
        const userCode = createUserCode();
        const deviceCode = createAuthToken(TokenPrefix.ReviewClient);

        const target = await pairs.start({
          ...input,
          principalId: caller.principalId,
          keyId: caller.keyId,
          pairId,
          userCode,
          tokenHash: hashAuthToken(deviceCode),
          handleNonce: crypto.randomUUID(),
        });

        return { ...target, pair_id: pairId, user_code: userCode, device_code: deviceCode };
      },
    }),
    listReviewClientPairs: validatedOperation({
      operation: catalog.listReviewClientPairs,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        return await pairs.list({ ...input, principalId: caller.principalId });
      },
    }),
    getReviewClientPair: validatedOperation({
      operation: catalog.getReviewClientPair,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        return await pairs.read({ ...input, principalId: caller.principalId });
      },
    }),
    approveReviewClientPair: validatedOperation({
      operation: catalog.approveReviewClientPair,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        return await pairs.approve({ ...input, principalId: caller.principalId });
      },
    }),
    revokeReviewClientPair: validatedOperation({
      operation: catalog.revokeReviewClientPair,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'session') {
          throw new KeyUnrecognized({});
        }

        return await pairs.revoke({ ...input, principalId: caller.principalId });
      },
    }),
    pollReviewClientPair: validatedOperation({
      operation: catalog.pollReviewClientPair,
      run: async ({ input }) => {
        const credential = Redacted.value(input.deviceCode);
        const state = await pairs.poll({ ...input, tokenHash: hashAuthToken(credential) });

        if (state.status === 'paired') {
          return { ...state, credential };
        }

        return state;
      },
    }),
    getReviewClientRequest: validatedOperation({
      operation: catalog.getReviewClientRequest,
      run: async ({ input, caller }) => {
        const reviewer = await authenticateReviewer(caller, input);

        return await requests.review({ ...input, ...reviewer });
      },
    }),
    decideReviewClientRequest: validatedOperation({
      operation: catalog.decideReviewClientRequest,
      run: async ({ input, caller }) => {
        const reviewer = await authenticateReviewer(caller, input);

        return await requests.decide({ ...input, ...reviewer });
      },
    }),
  };
}
