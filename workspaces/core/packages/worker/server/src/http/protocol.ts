import {
  Access,
  catalog,
  EXO_WAKE_TOKEN_PATTERN,
  findRoute,
  KeyMissing,
  KeyUnrecognized,
  RequestInvalid,
  REVIEW_CLIENT_TOKEN_PATTERN,
  RouteNotFound,
  WorkspaceOwnerRequired,
} from '@mechane/protocol';
import type { Operation, RouteMatch } from '@mechane/protocol';
import { HttpHeader, HttpMethod, WorkspaceId } from '@mechane/records';
import { hashAuthToken } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import { Option, Record, Schema } from 'effect';
import { bearerToken } from '../auth/bearer.ts';
import { readJsonBody } from './body.ts';
import { respondFailure } from './failure.ts';
import type { ProtocolHandlerOptions } from './types.ts';

const rateLimitedAccess: ReadonlySet<Operation['access']> = new Set([
  Access.Public,
  Access.SharingClient,
  Access.SharingGrant,
  Access.ExoWake,
  Access.ReviewClient,
]);

const sharingAccess: ReadonlySet<Operation['access']> = new Set([Access.SharingClient, Access.SharingGrant]);
const workspaceAccess: ReadonlySet<Operation['access']> = new Set([Access.Member, Access.Owner]);

type DecodeInput = {
  readonly request: Request;
  readonly url: URL;
  readonly route: RouteMatch;
  readonly operation: Operation;
};

async function decodeInput({ request, url, route, operation }: DecodeInput): Promise<object> {
  const rawBody = await readOperationBody(request);

  try {
    const params = Schema.decodeUnknownSync(operation.params, { onExcessProperty: 'error' })(route.params);

    const query = Schema.decodeUnknownSync(operation.query, { onExcessProperty: 'error' })(
      Record.fromEntries(url.searchParams),
    );

    const body = Schema.decodeUnknownSync(operation.body, { onExcessProperty: 'error' })(rawBody);

    return { ...params, ...query, ...body };
  } catch {
    throw new RequestInvalid({ reason: 'request fields do not match the operation schema' });
  }
}

async function readOperationBody(request: Request): Promise<unknown> {
  if (request.method === HttpMethod.Get) {
    return {};
  }

  return await readJsonBody(request);
}

type OperationCallerInput = {
  readonly operation: Operation;
  readonly authenticate: ProtocolHandlerOptions['authenticate'];
  readonly request: Request;
  readonly peerAddress: string | null;
};

async function operationCaller({
  operation,
  authenticate,
  request,
  peerAddress,
}: OperationCallerInput): Promise<AuthCaller> {
  if (operation.access === Access.Public) {
    return { authKind: 'public', principalId: null, keyId: null };
  }

  const isExoWake = operation.access === Access.ExoWake;

  const isReviewClient = operation.access === Access.ReviewClient;

  if (isExoWake || isReviewClient || sharingAccess.has(operation.access)) {
    const authorization = request.headers.get(HttpHeader.Authorization);

    if (authorization === null) {
      throw new KeyMissing({});
    }

    const token = bearerToken({ authorization });

    if (token === null) {
      throw new KeyUnrecognized({});
    }

    const tokenHash = hashAuthToken(token);

    if (isExoWake) {
      if (!EXO_WAKE_TOKEN_PATTERN.test(token)) {
        throw new KeyUnrecognized({});
      }

      return { authKind: 'exo_wake', principalId: null, keyId: null, tokenHash };
    }

    if (isReviewClient) {
      if (!REVIEW_CLIENT_TOKEN_PATTERN.test(token)) {
        throw new KeyUnrecognized({});
      }

      return {
        authKind: 'review_client',
        principalId: null,
        keyId: null,
        tokenHash,
        continuationKey: hashAuthToken(`review-continuation:${token}`),
      };
    }

    return { authKind: 'sharing', principalId: null, keyId: null, tokenHash };
  }

  return await authenticate(request, peerAddress);
}

function decodeWorkspaceId(value: unknown): WorkspaceId {
  try {
    return Schema.decodeUnknownSync(WorkspaceId)(value);
  } catch {
    throw new RequestInvalid({ reason: 'The workspace identifier is invalid' });
  }
}

export function createProtocolHandler({
  execute,
  authenticate,
  authorizeMembership,
  limitPublicRequest,
}: ProtocolHandlerOptions) {
  return async function handleProtocol(request: Request, peerAddress: string | null = null): Promise<Response | null> {
    try {
      const url = new URL(request.url);
      const matched = findRoute({ method: request.method, pathname: url.pathname });
      const route = Option.getOrNull(matched);

      if (route === null) {
        if (url.pathname.startsWith('/api/')) {
          throw new RouteNotFound({ method: request.method, path: url.pathname });
        }

        return null;
      }

      const operation = catalog[route.name];

      if (rateLimitedAccess.has(operation.access) && route.name !== 'health') {
        await limitPublicRequest(route.name, peerAddress);
      }

      const caller = await operationCaller({ operation, authenticate, request, peerAddress });

      if (workspaceAccess.has(operation.access)) {
        if (caller.principalId === null) {
          throw new KeyMissing({});
        }

        const workspaceId = decodeWorkspaceId(route.params['workspace_id']);

        const role = await authorizeMembership({ caller, workspaceId });

        if (operation.access === Access.Owner && role !== 'owner') {
          throw new WorkspaceOwnerRequired({ workspaceId });
        }
      }

      const input = await decodeInput({ request, url, route, operation });
      const output = await execute({ name: route.name, input, caller });
      const decoded = Schema.decodeUnknownSync(operation.output)(output);
      const body = Schema.encodeSync(operation.output)(decoded);

      return Response.json(body, { headers: { [HttpHeader.CacheControl]: 'no-store' } });
    } catch (failure) {
      return respondFailure({ failure, request });
    }
  };
}
