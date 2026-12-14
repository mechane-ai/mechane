import { computeExecutionAccessDigest, ManagedStoreError } from '@mechane/control-store';
import type { ControlStore, ManagedScope } from '@mechane/control-store';
import {
  allowedManagedMethods,
  canForwardManagedWorkerRequest,
  managedWorkerAccess,
  managedWorkspaceId,
  matchManagedRoute,
} from '@mechane/managed-protocol';
import { RequestInvalid } from '@mechane/protocol';
import type { ExecutionAccess } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType, SHA256_DIGEST_PATTERN } from '@mechane/records';
import { Option, Record, Result, Schema } from 'effect';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleAgentExecutionAccess } from '../src/managed/execution-access.ts';
import { managedFailure } from '../src/managed/failure.ts';
import { ManagedHttpError } from '../src/managed/http-error.ts';
import { decodeManagedQuery } from '../src/managed/request-input.ts';
import { managedBody, managedResponse, requireManagedHeaders } from '../src/managed/wire.ts';
import { authenticateManagedResourceWorker } from '../src/managed/work-auth.ts';
import { authenticateManagedOidc } from '../src/oidc/authenticate.ts';
import type { ManagedIdentitySettings } from '../src/oidc/settings.ts';

const TEST_TIMEOUT_MS = 5000;
const ALGORITHM = 'ES256';
const ISSUER_URL = 'https://oidc.example.test/nexus';
const ISSUER_NAME = 'nexus-oidc';
const AUDIENCE = 'mechane-managed';
const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const OIDC_ADMIN_PRINCIPAL_ID = '22222222-2222-4222-8222-222222222222';
const OIDC_DEVELOPER_PRINCIPAL_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_WORKSPACE_PRINCIPAL_ID = '44444444-4444-4444-8444-444444444444';
const AGENT_ID = 'agent_oidc_exec_access';
const ARCHIVED_AGENT_ID = 'agent_oidc_exec_archived';
const MISSING_AGENT_ID = 'agent_oidc_exec_missing';
const MANAGED_VERSION = '2023-06-01';
const MANAGED_BETA = 'managed-agents-2026-04-01';
const ALLOWED_SECRET_REF = 'nexus-github-pat';
const TEST_ORIGIN = 'https://mechane.example.test';
const TEST_REQUEST_ID = 'req_oidc_exec_access_test';
const RESTRICTED_SESSION_ID = 'sesn_oidc_restricted_access_test';

const ResponseKind = { AgentExecutionAccess: 'agent_execution_access', Error: 'error' } as const;

const AccessResponseSchema = Schema.Struct({
  type: Schema.Literal(ResponseKind.AgentExecutionAccess),
  agent_id: Schema.String,
  grantee_principal_id: Schema.String,
  configured: Schema.Boolean,
  variables: Schema.Record(Schema.String, Schema.String),
  secrets: Schema.Record(Schema.String, Schema.String),
  restricted_command: Schema.optionalKey(
    Schema.Struct({
      session_id: Schema.String,
      exo_wake_grant_id: Schema.optionalKey(Schema.String),
      script: Schema.String,
      secrets: Schema.Record(Schema.String, Schema.String),
    }),
  ),
  digest: Schema.String,
});

const ErrorEnvelopeSchema = Schema.Struct({
  type: Schema.Literal(ResponseKind.Error),
  error: Schema.Struct({ type: Schema.String, message: Schema.String }),
});

type AccessResponse = typeof AccessResponseSchema.Type;
type ErrorEnvelope = typeof ErrorEnvelopeSchema.Type;
type CommandAccessStore = Pick<ControlStore['managed']['installed']['commandAccess'], 'get' | 'set'>;
type WorkerTokenStore = Pick<ControlStore['managed']['worker'], 'tokenScope'>;
type RoutePathInput = { readonly agent: string; readonly grantee?: string };

type Harness = {
  readonly sendSuccess: (request: Request) => Promise<{ readonly status: number; readonly body: AccessResponse }>;
  readonly sendFailure: (request: Request) => Promise<{ readonly status: number; readonly body: ErrorEnvelope }>;
  readonly signToken: (input: { readonly subject: string; readonly groups: ReadonlyArray<string> }) => Promise<string>;
};

function executionAccessPath({ agent, grantee }: RoutePathInput): string {
  const pathname = ['', 'v1', 'agents', agent, 'execution-access'].join('/');

  if (grantee === undefined) {
    return pathname;
  }

  const query = new URLSearchParams({ grantee_principal_id: grantee });

  return `${pathname}?${query.toString()}`;
}

function grantKey(input: { readonly agent: string; readonly grantee: string }): string {
  return [input.agent, input.grantee].join(':');
}

async function readAccessResponse(
  response: Response,
): Promise<{ readonly status: number; readonly body: AccessResponse }> {
  const raw: unknown = await response.json();

  return { status: response.status, body: Result.getOrThrow(Schema.decodeUnknownResult(AccessResponseSchema)(raw)) };
}

async function readErrorResponse(
  response: Response,
): Promise<{ readonly status: number; readonly body: ErrorEnvelope }> {
  const raw: unknown = await response.json();

  return { status: response.status, body: Result.getOrThrow(Schema.decodeUnknownResult(ErrorEnvelopeSchema)(raw)) };
}

async function createOidcHarness(): Promise<Harness> {
  const keys = await generateKeyPair(ALGORITHM);
  const publicJwk = await exportJWK(keys.publicKey);
  const grants = new Map<string, ExecutionAccess>();
  const knownPrincipals = new Set([OIDC_ADMIN_PRINCIPAL_ID, OIDC_DEVELOPER_PRINCIPAL_ID, OTHER_WORKSPACE_PRINCIPAL_ID]);

  const oidcSettings: ManagedIdentitySettings = [
    {
      name: ISSUER_NAME,
      issuer_url: ISSUER_URL,
      audiences: [AUDIENCE],
      groups_claim: 'groups',
      roles: [
        { group: 'mechane-admins', role: 'admin' },
        { group: 'mechane-devs', role: 'developer' },
      ],
      jwks: { keys: [{ ...publicJwk, kty: 'EC', alg: ALGORITHM, kid: 'oidc-test-key' }] },
    },
  ];

  const workspace = { workspaceId: WORKSPACE_ID, workspaceName: 'default', dailyCapMicros: 1_000_000 };

  const commandAccess: CommandAccessStore = {
    get: async ({ agentId, granteePrincipalId }) => {
      if (agentId === MISSING_AGENT_ID) {
        throw new ManagedStoreError(HttpStatusCode.NotFound, 'Agent not found');
      }

      if (!knownPrincipals.has(granteePrincipalId)) {
        throw new RequestInvalid({ reason: 'The agent and command grantee must belong to this workspace' });
      }

      return grants.get(grantKey({ agent: agentId, grantee: granteePrincipalId })) ?? null;
    },
    set: async ({ agentId, granteePrincipalId, access }) => {
      if (agentId === MISSING_AGENT_ID) {
        throw new ManagedStoreError(HttpStatusCode.NotFound, 'Agent not found');
      }

      if (agentId === ARCHIVED_AGENT_ID) {
        throw new RequestInvalid({ reason: 'Archived agents cannot receive command grants' });
      }

      if (!knownPrincipals.has(granteePrincipalId)) {
        throw new RequestInvalid({ reason: 'The agent and command grantee must belong to this workspace' });
      }

      const key = grantKey({ agent: agentId, grantee: granteePrincipalId });

      if (access === null) {
        grants.delete(key);

        return null;
      }

      for (const reference of Record.values(access.secrets)) {
        if (reference !== ALLOWED_SECRET_REF) {
          throw new RequestInvalid({
            reason: 'configuration references a credential that is not present in this workspace',
          });
        }
      }

      grants.set(key, access);

      return access;
    },
  };

  const worker: WorkerTokenStore = {
    tokenScope: async () => ({
      workspaceId: WORKSPACE_ID,
      principalId: OIDC_ADMIN_PRINCIPAL_ID,
      sessionId: 'sesn_worker_test',
      environmentId: 'env_worker_test',
      isInstalled: true,
      workId: 'work_worker_test',
      leaseId: 'lease_worker_test',
    }),
  };

  const store = {
    auth: {
      resolveManagedOidcPrincipal: async ({ subject }: { readonly subject: string }): Promise<string> => {
        if (subject === 'service:nexus-admin') {
          return OIDC_ADMIN_PRINCIPAL_ID;
        }

        return OIDC_DEVELOPER_PRINCIPAL_ID;
      },
    },
    managed: { installed: { commandAccess }, worker },
  };

  async function authenticate(request: Request): Promise<ManagedScope> {
    const scope = await authenticateManagedOidc({ request, settings: oidcSettings, workspace, store });

    if (scope === null) {
      throw new ManagedHttpError(HttpStatusCode.Unauthorized, 'Use an installation credential');
    }

    return scope;
  }

  async function executeRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const matched = matchManagedRoute({ method: request.method, pathname: path, isConsole: false });

    if (Option.isNone(matched)) {
      const allowed = allowedManagedMethods({ pathname: path });

      if (allowed.length > 0) {
        throw new ManagedHttpError(HttpStatusCode.MethodNotAllowed, 'Method not allowed', {
          [HttpHeader.Allow]: allowed.join(', '),
        });
      }

      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Resource not found');
    }

    requireManagedHeaders(request, path);

    const route = matched.value;
    const query = decodeManagedQuery({ route, query: [...url.searchParams] });
    const access = managedWorkerAccess({ operation: route.operation });
    const callerWorker = await authenticateManagedResourceWorker({
      store,
      request,
      isToolResult: access === 'tool_result',
    });

    if (callerWorker !== null && access === 'denied') {
      throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Work credential cannot access this operation');
    }

    const scope = await authenticate(request);
    const body = await managedBody(route, request);

    const result = await handleAgentExecutionAccess({
      operation: route.operation,
      params: route.params,
      query,
      body,
      scope,
      store,
    });

    const response = managedResponse(result, TEST_REQUEST_ID);

    response.headers.set(HttpHeader.AnthropicWorkspaceId, managedWorkspaceId(scope));

    return response;
  }

  async function sendSuccess(request: Request): Promise<{ readonly status: number; readonly body: AccessResponse }> {
    return await readAccessResponse(await executeRequest(request));
  }

  async function sendFailure(request: Request): Promise<{ readonly status: number; readonly body: ErrorEnvelope }> {
    let captured: unknown = undefined;

    await assert.rejects(executeRequest(request), (error: unknown) => {
      captured = error;

      return true;
    });

    return await readErrorResponse(managedFailure(captured, request, TEST_REQUEST_ID));
  }

  return {
    sendSuccess,
    sendFailure,
    signToken: async ({ subject, groups }) =>
      await new SignJWT({ groups })
        .setProtectedHeader({ alg: ALGORITHM, kid: 'oidc-test-key' })
        .setIssuer(ISSUER_URL)
        .setAudience(AUDIENCE)
        .setSubject(subject)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(keys.privateKey),
  };
}

function managedRequest({
  method,
  path,
  token,
  body,
}: {
  readonly method: string;
  readonly path: string;
  readonly token?: string;
  readonly body?: unknown;
}): Request {
  const headers = new Headers({
    [HttpHeader.AnthropicVersion]: MANAGED_VERSION,
    [HttpHeader.AnthropicBeta]: MANAGED_BETA,
  });

  if (token !== undefined) {
    headers.set(HttpHeader.Authorization, `Bearer ${token}`);
  }

  const target = new URL(path, TEST_ORIGIN);

  if (body === undefined) {
    return new Request(target, { method, headers });
  }

  headers.set(HttpHeader.ContentType, MediaType.Json);

  return new Request(target, { method, headers, body: JSON.stringify(body) });
}

void test(
  'OIDC admin principal puts and reads back /v1/agents/{agent_id}/execution-access without API key or membership',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const agentPath = executionAccessPath({ agent: AGENT_ID });
    const getMatch = matchManagedRoute({ method: HttpMethod.Get, pathname: agentPath, isConsole: false });
    const putMatch = matchManagedRoute({ method: HttpMethod.Put, pathname: agentPath, isConsole: false });

    assert.ok(Option.isSome(getMatch));
    assert.equal(getMatch.value.operation, 'MechaneGetAgentExecutionAccess');
    assert.ok(Option.isSome(putMatch));
    assert.equal(putMatch.value.operation, 'MechanePutAgentExecutionAccess');

    const { sendSuccess, signToken } = await createOidcHarness();
    const adminToken = await signToken({ subject: 'service:nexus-admin', groups: ['mechane-admins'] });

    const before = await sendSuccess(managedRequest({ method: HttpMethod.Get, path: agentPath, token: adminToken }));

    assert.equal(before.status, HttpStatusCode.Ok);
    assert.deepEqual(before.body, {
      type: 'agent_execution_access',
      agent_id: AGENT_ID,
      grantee_principal_id: OIDC_ADMIN_PRINCIPAL_ID,
      configured: false,
      variables: {},
      secrets: {},
      digest: computeExecutionAccessDigest({ variables: {}, secrets: {} }),
    });

    const updated = await sendSuccess(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: adminToken,
        body: { variables: { Z_VAR: 'last', A_VAR: 'first' }, secrets: { GITHUB_TOKEN: ALLOWED_SECRET_REF } },
      }),
    );

    assert.equal(updated.status, HttpStatusCode.Ok);
    assert.equal(updated.body.type, 'agent_execution_access');
    assert.equal(updated.body.agent_id, AGENT_ID);
    assert.equal(updated.body.grantee_principal_id, OIDC_ADMIN_PRINCIPAL_ID);
    assert.equal(updated.body.configured, true);
    assert.deepEqual(Record.keys(updated.body.variables), ['A_VAR', 'Z_VAR']);
    assert.deepEqual(updated.body.variables, { A_VAR: 'first', Z_VAR: 'last' });
    assert.deepEqual(updated.body.secrets, { GITHUB_TOKEN: ALLOWED_SECRET_REF });
    assert.match(updated.body.digest, SHA256_DIGEST_PATTERN);

    const readBack = await sendSuccess(managedRequest({ method: HttpMethod.Get, path: agentPath, token: adminToken }));

    assert.equal(readBack.status, HttpStatusCode.Ok);
    assert.deepEqual(readBack.body, updated.body);

    const explicitGranteePut = await sendSuccess(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: adminToken,
        body: { variables: { MODE: 'delegated' }, secrets: {}, grantee_principal_id: OTHER_WORKSPACE_PRINCIPAL_ID },
      }),
    );

    assert.equal(explicitGranteePut.status, HttpStatusCode.Ok);
    assert.equal(explicitGranteePut.body.grantee_principal_id, OTHER_WORKSPACE_PRINCIPAL_ID);

    const explicitGranteeGet = await sendSuccess(
      managedRequest({
        method: HttpMethod.Get,
        path: executionAccessPath({ agent: AGENT_ID, grantee: OTHER_WORKSPACE_PRINCIPAL_ID }),
        token: adminToken,
      }),
    );

    assert.equal(explicitGranteeGet.status, HttpStatusCode.Ok);
    assert.deepEqual(explicitGranteeGet.body, explicitGranteePut.body);
  },
);

void test(
  'managed execution access round-trips a restricted command with credential references',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const path = executionAccessPath({ agent: AGENT_ID });
    const { sendSuccess, signToken } = await createOidcHarness();
    const token = await signToken({ subject: 'service:nexus-admin', groups: ['mechane-admins'] });
    const restrictedCommand = {
      session_id: RESTRICTED_SESSION_ID,
      script: 'test -n "$GITHUB_TOKEN"',
      secrets: { GITHUB_TOKEN: ALLOWED_SECRET_REF },
    };
    const access = { variables: {}, secrets: {}, restricted_command: restrictedCommand };
    const saved = await sendSuccess(managedRequest({ method: HttpMethod.Put, path, token, body: access }));
    const loaded = await sendSuccess(managedRequest({ method: HttpMethod.Get, path, token }));

    assert.deepEqual(saved.body.restricted_command, restrictedCommand);
    assert.deepEqual(loaded.body.restricted_command, restrictedCommand);
    assert.deepEqual(loaded.body.secrets, {});
    assert.notEqual(loaded.body.digest, computeExecutionAccessDigest({ variables: {}, secrets: {} }));

    const direct = { ...restrictedCommand, exo_wake_grant_id: 'ac495f7e-143f-485e-919b-d573ce75e934' };
    const body = { ...access, restricted_command: direct };
    const approved = await sendSuccess(managedRequest({ method: HttpMethod.Put, path, token, body }));
    assert.deepEqual(approved.body.restricted_command, direct);
    assert.notEqual(approved.body.digest, saved.body.digest);
  },
);

void test(
  'non-admin OIDC principal, unauthenticated callers, and sandbox worker credentials are rejected',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const agentPath = executionAccessPath({ agent: AGENT_ID });
    const { sendFailure, signToken } = await createOidcHarness();
    const developerToken = await signToken({ subject: 'service:nexus-dev', groups: ['mechane-devs'] });

    const devGet = await sendFailure(
      managedRequest({ method: HttpMethod.Get, path: agentPath, token: developerToken }),
    );

    assert.equal(devGet.status, HttpStatusCode.Forbidden);
    assert.equal(devGet.body.error.type, 'permission_error');

    const devPut = await sendFailure(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: developerToken,
        body: { variables: { OK: '1' }, secrets: {} },
      }),
    );

    assert.equal(devPut.status, HttpStatusCode.Forbidden);
    assert.equal(devPut.body.error.type, 'permission_error');

    const unauthenticated = await sendFailure(managedRequest({ method: HttpMethod.Get, path: agentPath }));

    assert.equal(unauthenticated.status, HttpStatusCode.Unauthorized);
    assert.equal(unauthenticated.body.error.type, 'authentication_error');

    const workerGetRequest = managedRequest({
      method: HttpMethod.Get,
      path: agentPath,
      token: 'sk-ant-req-sandbox-worker-token',
    });
    const workerPutRequest = managedRequest({
      method: HttpMethod.Put,
      path: agentPath,
      token: 'sk-ant-req-sandbox-worker-token',
      body: { variables: {}, secrets: {} },
    });

    assert.equal(canForwardManagedWorkerRequest({ request: workerGetRequest }), false);
    assert.equal(canForwardManagedWorkerRequest({ request: workerPutRequest }), false);

    const workerResponse = await sendFailure(workerGetRequest);

    assert.equal(workerResponse.status, HttpStatusCode.Forbidden);
    assert.equal(workerResponse.body.error.type, 'permission_error');
  },
);

void test(
  'invalid variables, unknown secret refs, invalid grantee_principal_id, archived agents, and missing agents return 400 or 404',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const agentPath = executionAccessPath({ agent: AGENT_ID });
    const { sendFailure, signToken } = await createOidcHarness();
    const adminToken = await signToken({ subject: 'service:nexus-admin', groups: ['mechane-admins'] });

    const reservedVariable = await sendFailure(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: adminToken,
        body: { variables: { MECHANE_INTERNAL: 'blocked' }, secrets: {} },
      }),
    );

    assert.equal(reservedVariable.status, HttpStatusCode.BadRequest);
    assert.equal(reservedVariable.body.error.type, 'invalid_request_error');

    const unknownSecretRef = await sendFailure(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: adminToken,
        body: { variables: {}, secrets: { API_KEY: 'missing-secret-ref' } },
      }),
    );

    assert.equal(unknownSecretRef.status, HttpStatusCode.BadRequest);
    assert.equal(unknownSecretRef.body.error.type, 'invalid_request_error');

    const invalidGrantee = await sendFailure(
      managedRequest({
        method: HttpMethod.Put,
        path: agentPath,
        token: adminToken,
        body: { variables: {}, secrets: {}, grantee_principal_id: 'not-a-uuid' },
      }),
    );

    assert.equal(invalidGrantee.status, HttpStatusCode.BadRequest);
    assert.equal(invalidGrantee.body.error.type, 'invalid_request_error');

    const archivedAgent = await sendFailure(
      managedRequest({
        method: HttpMethod.Put,
        path: executionAccessPath({ agent: ARCHIVED_AGENT_ID }),
        token: adminToken,
        body: { variables: { OK: '1' }, secrets: {} },
      }),
    );

    assert.equal(archivedAgent.status, HttpStatusCode.BadRequest);
    assert.equal(archivedAgent.body.error.type, 'invalid_request_error');

    const missingAgent = await sendFailure(
      managedRequest({
        method: HttpMethod.Get,
        path: executionAccessPath({ agent: MISSING_AGENT_ID }),
        token: adminToken,
      }),
    );

    assert.equal(missingAgent.status, HttpStatusCode.NotFound);
    assert.equal(missingAgent.body.error.type, 'not_found_error');
  },
);
