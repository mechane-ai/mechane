import { ManagedStoreError } from '@mechane/control-store';
import type { ControlStore, ManagedScope } from '@mechane/control-store';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { managedPageQuery } from './page-query.ts';
import type { ManagedRequest } from './types.ts';

type EnvironmentKeyStore = Pick<ControlStore['managed']['worker']['environments'], 'issueKey' | 'revokeKey'>;
type EnvironmentOperationStore = Pick<
  ControlStore['managed']['worker']['environments'],
  'create' | 'list' | 'get' | 'update' | 'archive' | 'remove'
>;

type KeyRequest = {
  readonly request: Request;
  readonly store: { readonly managed: { readonly worker: { readonly environments: EnvironmentKeyStore } } };
  readonly peerAddress: string | null;
  readonly authenticate: (request: Request, peerAddress: string | null) => Promise<ManagedScope>;
};

type EnvironmentOperationInput = Pick<ManagedRequest, 'operation' | 'params' | 'query' | 'body' | 'scope'> & {
  readonly configuration: {
    readonly sandbox: Pick<
      ManagedRequest['configuration']['sandbox'],
      'guestImageDigest' | 'additionalTools' | 'webAccess' | 'additionalHosts'
    >;
  };
  readonly store: { readonly managed: { readonly worker: { readonly environments: EnvironmentOperationStore } } };
};

const KeyPath = /^\/internal\/managed\/environments\/([^/]+)\/keys(?:\/([^/]+))?$/u;

const DEFAULT_KEY_DAYS = 365;
const KEY_MAX_DAYS = 1095;

function environmentKeyDays(url: URL): number {
  const values = url.searchParams.getAll('expires_in_days');
  if (values.length === 0) {
    return DEFAULT_KEY_DAYS;
  }

  const [value] = values;
  if (values.length !== 1 || value === undefined || !/^[1-9][0-9]*$/u.test(value) || Number(value) > KEY_MAX_DAYS) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Expected expires_in_days between 1 and 1095.');
  }

  return Number(value);
}

export async function handleManagedEnvironmentKeys({ request, store, peerAddress, authenticate }: KeyRequest) {
  const url = new URL(request.url);
  const match = KeyPath.exec(url.pathname);

  if (match === null) {
    return null;
  }

  const [, id, keyId] = match;

  if (id === undefined) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment not found.');
  }

  const scope = await authenticate(request, peerAddress);
  const environments = store.managed.worker.environments;
  const headers = { [HttpHeader.CacheControl]: 'no-store' };

  if (request.method === HttpMethod.Post && keyId === undefined) {
    const key = await environments.issueKey({ scope, id, expiresInDays: environmentKeyDays(url) });

    return Response.json(key, { headers });
  }

  if (request.method === HttpMethod.Delete && keyId !== undefined) {
    const result = await environments.revokeKey({ scope, id, keyId });

    return Response.json(result, { headers });
  }

  throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment key operation not found.');
}

export async function handleEnvironmentOperation({
  operation,
  params,
  query,
  body,
  scope,
  store,
  configuration,
}: EnvironmentOperationInput) {
  const environments = store.managed.worker.environments;

  if (operation === 'beta_create_environment_v1_environments_post') {
    const installationDefaults = {
      guestImageDigest: configuration.sandbox.guestImageDigest,
      additionalTools: configuration.sandbox.additionalTools,
      webAccess: configuration.sandbox.webAccess,
      additionalHosts: configuration.sandbox.additionalHosts,
    };

    return await environments.create({ scope, body, installationDefaults });
  }

  if (operation === 'beta_list_environments_v1_environments_get') {
    return await environments.list({ scope, query: managedPageQuery(query) });
  }

  const id = params['environment_id'];

  if (id === undefined) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment not found.');
  }

  switch (operation) {
    case 'beta_get_environment_v1_environments__environment_id__get': {
      const environment = await environments.get({ scope, id });

      if (environment === null) {
        throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment not found.');
      }

      return environment;
    }
    case 'beta_update_environment_v1_environments__environment_id__post':
      return await environments.update({ scope, id, body });
    case 'beta_archive_environment_v1_environments__environment_id__archive_post':
      return await environments.archive({ scope, id });
    case 'beta_delete_environment_v1_environments__environment_id__delete':
      return await environments.remove({ scope, id });
    default:
      throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment operation not found.');
  }
}
