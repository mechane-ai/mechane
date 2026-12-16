import { KeyMissing } from '@mechane/protocol';
import { limitAuthentication, resolveAuthentication } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import { readBearerToken } from '../http/bearer.ts';
import { READ_METHODS } from '../http/methods.ts';
import { readCookie, requireBrowserOrigin } from './cookies.ts';
import type { AuthRequest } from './types.ts';

type RequestCredential = { readonly kind: 'key' | 'session'; readonly token: string };
type RequestCredentialInput = { readonly request: Request; readonly origin: string };

function requestCredential({ request, origin }: RequestCredentialInput): RequestCredential {
  const bearer = readBearerToken({ request });

  if (bearer !== null) {
    return { kind: 'key', token: bearer };
  }

  const token = readCookie({ request, origin, name: 'session' });

  if (token === null) {
    throw new KeyMissing({});
  }

  if (!READ_METHODS.has(request.method)) {
    requireBrowserOrigin(request, origin);
  }

  return { kind: 'session', token };
}

async function authenticatedCaller({ request, store, configuration, peerAddress }: AuthRequest): Promise<AuthCaller> {
  try {
    const credential = requestCredential({ request, origin: configuration.origin });

    return await resolveAuthentication({ store, configuration, credential });
  } catch (failure) {
    await limitAuthentication({ store, configuration, policy: 'address', subject: peerAddress ?? 'unavailable' });

    throw failure;
  }
}

export async function authenticateRequest(input: AuthRequest): Promise<AuthCaller> {
  const caller = await authenticatedCaller(input);

  if (caller.principalId !== null) {
    await limitAuthentication({
      store: input.store,
      configuration: input.configuration,
      policy: 'principal',
      subject: caller.principalId,
    });
  }

  return caller;
}
