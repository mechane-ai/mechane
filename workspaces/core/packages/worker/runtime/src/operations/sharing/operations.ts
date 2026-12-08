import type { ControlStore } from '@mechane/control-store';
import { catalog, KeyUnrecognized, RequestInvalid, SharingGrantDays } from '@mechane/protocol';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthenticationConfiguration } from '../auth/configuration.ts';
import { createAuthToken, hashAuthToken } from '../auth/secrets.ts';
import type { AuthCaller } from '../types.ts';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import { createReaderOperations } from './read.ts';
import { requireSharingCredential } from './require-credential.ts';

type SharingOptions = { readonly store: ControlStore; readonly authentication: AuthenticationConfiguration };

type RegisteredClientInput = {
  readonly caller: AuthCaller;
  readonly registration: AuthenticationConfiguration['sharingClient'];
  readonly redirectUri: string;
};

function requireRegisteredClient({ caller, registration, redirectUri }: RegisteredClientInput): void {
  const tokenHash = requireSharingCredential(caller);

  if (registration === null) {
    throw new KeyUnrecognized({});
  }

  const encoder = new TextEncoder();
  const expectedDigest = encoder.encode(registration.secretHash);
  const suppliedDigest = encoder.encode(tokenHash);

  if (!timingSafeEqual(expectedDigest, suppliedDigest)) {
    throw new KeyUnrecognized({});
  }

  if (registration.redirectUri !== redirectUri) {
    throw new RequestInvalid({ reason: 'The redirect URI does not match the registered client' });
  }
}

export function createSharingOperations({ store, authentication }: SharingOptions) {
  const sharing = store.managed.sharing;
  const registration = authentication.sharingClient;

  const identityPolicy = {
    administratorSubjects: authentication.administrators.map(({ subject }) => subject),
    allowedSubjects: authentication.allowedIdentities?.map(({ subject }) => subject) ?? null,
  };

  return {
    ...createReaderOperations({ sharing, identityPolicy }),
    startSharingRequest: validatedOperation({
      operation: catalog.startSharingRequest,
      run: async ({ input, caller }) => {
        requireRegisteredClient({ caller, registration, redirectUri: input.redirectUri });

        const requestId = createAuthToken('mqr_');

        const request = await sharing.startRequest({ ...input, requestHash: hashAuthToken(requestId) });

        const consent = new URL('/console', authentication.origin);

        consent.searchParams.set('shareRequest', requestId);

        return { authorization_url: consent.href, ...request };
      },
    }),
    previewSharingRequest: validatedOperation({
      operation: catalog.previewSharingRequest,
      run: async ({ input, caller }) => {
        requireAuthenticated(caller);

        return await sharing.previewRequest({ requestHash: hashAuthToken(input.requestId) });
      },
    }),
    approveSharingRequest: validatedOperation({
      operation: catalog.approveSharingRequest,
      run: async ({ input, caller }) => {
        if (registration === null) {
          throw new RequestInvalid({ reason: 'The sharing client is not registered' });
        }

        const code = createAuthToken('mqc_');

        const approved = await sharing.authorize({
          identityPolicy,
          ...input,
          durationDays: input.durationDays ?? SharingGrantDays.Default,
          requestHash: hashAuthToken(input.requestId),
          codeHash: hashAuthToken(code),
          principalId: requireAuthenticated(caller).principalId,
        });

        if (approved.redirectUri !== registration.redirectUri) {
          throw new RequestInvalid({ reason: 'The client registration changed during approval' });
        }

        const redirect = new URL(registration.redirectUri);

        redirect.searchParams.set('code', code);
        redirect.searchParams.set('state', approved.state);

        return { redirect_url: redirect.href };
      },
    }),
    exchangeSharingCode: validatedOperation({
      operation: catalog.exchangeSharingCode,
      run: async ({ input, caller }) => {
        requireRegisteredClient({ caller, registration, redirectUri: input.redirectUri });

        const token = createAuthToken('mqg_');
        const codeChallenge = createHash('sha256').update(input.codeVerifier).digest('base64url');

        const grant = await sharing.exchange({
          identityPolicy,
          clientId: input.clientId,
          redirectUri: input.redirectUri,
          exoWorkspaceId: input.exoWorkspaceId,
          codeHash: hashAuthToken(input.code),
          codeChallenge,
          tokenHash: hashAuthToken(token),
        });

        return { grant_id: grant.grantId, expires_in: grant.expiresIn, access_token: token, token_type: 'Bearer' };
      },
    }),
    listSharingGrants: validatedOperation({
      operation: catalog.listSharingGrants,
      run: async ({ input, caller }) =>
        await sharing.listGrants({ ...input, principalId: requireAuthenticated(caller).principalId }),
    }),
    revokeSharingGrant: validatedOperation({
      operation: catalog.revokeSharingGrant,
      run: async ({ input, caller }) =>
        await sharing.revokeGrant({ ...input, principalId: requireAuthenticated(caller).principalId }),
    }),
  };
}
