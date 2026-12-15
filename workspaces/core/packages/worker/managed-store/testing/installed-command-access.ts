import { encryptCredential, ManagedStoreError, openPool } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, RequestInvalid, WorkspaceNotFound } from '@mechane/protocol';
import { HttpStatusCode, ManagedSessionId, SHA256_DIGEST_PATTERN } from '@mechane/records';
import { Option, Record, Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { commandGrantPrincipalsMigrationSql } from '../src/store/managed/command-grant-principals-schema.ts';
import {
  computeExecutionAccessDigest,
  createInstalledCommandAccess,
  readWakeCommandDigest,
} from '../src/store/managed/installed-command-access.ts';
import { digestWorkToken } from '../src/store/managed/work-records.ts';

const APPROVED_BASH = { name: 'bash', enabled: true } as const;
const DEDICATED_TOOLSET = {
  type: 'agent_toolset_20260401',
  default_config: { enabled: false },
  configs: [APPROVED_BASH],
} as const;
const ACTIVE_POLICY = { isSuspended: false, hasSandboxes: true, machines: 1, dailyAllowanceMicros: 0 } as const;
const WAKE_GRANT_ID = '66666666-6666-4666-8666-666666666666';
const WAKE_OCCURRENCE_ID = '77777777-7777-4777-8777-777777777777';
const WAKE_RUN_ID = '88888888-8888-4888-8888-888888888888';
const TEST_TIMEOUT_MS = 5000;
const HEX_LENGTH = 64;
const CREDENTIAL_PURPOSE = 'mechane.workspace-credential.v1';
const TEST_DATABASE_URL = 'postgres://127.0.0.1:5432/mechane';
const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const OIDC_ADMIN_PRINCIPAL_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_MEMBER_PRINCIPAL_ID = '33333333-3333-4333-8333-333333333333';
const OUTSIDER_PRINCIPAL_ID = '44444444-4444-4444-8444-444444444444';
const RUNTIME_ID = '55555555-5555-4555-8555-555555555555';
const AGENT_ID = 'agent_oidc_access_test';
const ARCHIVED_AGENT_ID = 'agent_oidc_archived_test';
const ENVIRONMENT_ID = 'env_oidc_access_test';
const SESSION_ID = 'sesn_oidc_access_test';
const SECOND_SESSION_ID = 'sesn_oidc_second_session';
const NON_INSTALLED_SESSION_ID = 'sesn_oidc_non_installed_session';
const WORK_ID = 'work_oidc_access_test';
const WORK_TOKEN = 'sk-ant-req-test-work-token-01';
const SECOND_WORK_TOKEN = 'sk-ant-req-test-work-token-02';
const SECRET_REF = 'github-pat';
const SECRET_VALUE = 'ghp_test_secret_token_value';

const TEST_KEYRING = { current: 'v1', keys: { v1: 'a'.repeat(HEX_LENGTH) } } as const satisfies CredentialKeyring;
const LEGACY_GRANT = Schema.Struct({
  variables: Schema.Record(Schema.String, Schema.String),
  secrets: Schema.Record(Schema.String, Schema.String),
});

type AgentState = { readonly archivedAt: Option.Option<string>; readonly runtime: string };
type StoredCredential = {
  readonly reference: string;
  readonly key_version: string;
  readonly nonce: string;
  readonly ciphertext: string;
};
type SessionState = {
  readonly workspace: string;
  readonly agent: string;
  readonly runtimeMech: string;
  readonly creator: string;
  readonly isInstalled: boolean;
};
type AuditEntry = { readonly action: string; readonly principal: string; readonly target: string };
type WorkAllocation = { readonly workspace: string; readonly session: string };

type Readiness = { readonly tools?: unknown; readonly policy?: unknown };
type FakeDatabaseHandle = {
  readonly setReadiness: (change: Readiness) => void;
  readonly context: StoreContext;
  readonly hasMembership: (input: { readonly workspace: string; readonly principal: string }) => boolean;
  readonly readAudits: () => ReadonlyArray<AuditEntry>;
  readonly readStoredGrant: () => unknown;
};

function compositeKey(parts: ReadonlyArray<string>): string {
  return parts.join('|');
}

function auditTargetKey(input: { readonly agent: string; readonly principal: string }): string {
  return [input.agent, input.principal].join('/');
}

function queryParam(values: ReadonlyArray<unknown>, index: number): string {
  const value = values[index];

  assert.equal(typeof value, 'string');

  return String(value);
}

function queryStringArray(values: ReadonlyArray<unknown>, index: number): ReadonlyArray<string> {
  const value = values[index];

  assert.ok(Array.isArray(value));

  const output: Array<string> = [];

  for (const item of value) {
    if (typeof item === 'string') {
      output.push(item);
    }
  }

  return output;
}

async function createSeededDatabase(testContext: TestContext): Promise<FakeDatabaseHandle> {
  const envelope = await encryptCredential(
    { purpose: CREDENTIAL_PURPOSE, workspaceId: WORKSPACE_ID, reference: SECRET_REF },
    TEST_KEYRING,
    Redacted.make(SECRET_VALUE),
  );

  let readiness: Readiness = {};
  const workspaces = new Set([WORKSPACE_ID]);
  const memberships = new Map<string, 'owner' | 'member'>([
    [compositeKey([WORKSPACE_ID, OWNER_MEMBER_PRINCIPAL_ID]), 'owner'],
  ]);
  const oidcIdentities = new Set([compositeKey([WORKSPACE_ID, OIDC_ADMIN_PRINCIPAL_ID])]);
  const installations = new Set<string>();
  const agents = new Map<string, AgentState>([
    [compositeKey([WORKSPACE_ID, AGENT_ID]), { archivedAt: Option.none(), runtime: RUNTIME_ID }],
    [
      compositeKey([WORKSPACE_ID, ARCHIVED_AGENT_ID]),
      { archivedAt: Option.some('2026-12-01T00:00:00.000Z'), runtime: RUNTIME_ID },
    ],
  ]);
  const grants = new Map<string, string>();
  const credentials = new Map<string, StoredCredential>([
    [
      compositeKey([WORKSPACE_ID, SECRET_REF]),
      {
        reference: SECRET_REF,
        key_version: envelope.keyVersion,
        nonce: envelope.nonce,
        ciphertext: envelope.ciphertext,
      },
    ],
  ]);
  const installedSession: SessionState = {
    workspace: WORKSPACE_ID,
    agent: AGENT_ID,
    runtimeMech: RUNTIME_ID,
    creator: OIDC_ADMIN_PRINCIPAL_ID,
    isInstalled: true,
  };
  const sessions = new Map<string, SessionState>([
    [SESSION_ID, installedSession],
    [SECOND_SESSION_ID, installedSession],
    [NON_INSTALLED_SESSION_ID, { ...installedSession, isInstalled: false }],
  ]);
  const activeWorkByTokenHash = new Map<string, WorkAllocation>([
    [digestWorkToken(WORK_TOKEN), { workspace: WORKSPACE_ID, session: SESSION_ID }],
    [digestWorkToken(SECOND_WORK_TOKEN), { workspace: WORKSPACE_ID, session: SECOND_SESSION_ID }],
  ]);
  const audits: Array<AuditEntry> = [];
  let commandDigest = Option.none<string>();
  let isWakeRevoked = false;

  function runRows(sql: string, values: ReadonlyArray<unknown>): ReadonlyArray<Readonly<Record<string, unknown>>> {
    const normalized = sql.replaceAll(/\s+/gu, ' ').trim();

    if (normalized.startsWith('SELECT id FROM mechane.workspaces WHERE id=$1')) {
      const workspace = queryParam(values, 0);

      return workspaces.has(workspace) ? [{ id: workspace }] : [];
    }

    if (normalized.includes('FROM mechane.workspaces workspace JOIN mechane.memberships membership')) {
      const workspace = queryParam(values, 0);
      const principal = queryParam(values, 1);
      const role = memberships.get(compositeKey([workspace, principal]));

      return role === undefined ? [] : [{ role, personal_owner_id: null }];
    }

    if (normalized.startsWith('SELECT archived_at FROM mechane.managed_agents WHERE workspace_id=$1 AND id=$2')) {
      const workspace = queryParam(values, 0);
      const agent = queryParam(values, 1);
      const found = agents.get(compositeKey([workspace, agent]));

      return found === undefined ? [] : [{ archived_at: Option.getOrNull(found.archivedAt) }];
    }

    if (normalized.includes('FROM mechane.managed_oidc_identities WHERE workspace_id=$1 AND principal_id=$2')) {
      const workspace = queryParam(values, 0);
      const principal = queryParam(values, 1);
      const key = compositeKey([workspace, principal]);
      const exists = memberships.has(key) || oidcIdentities.has(key) || installations.has(key);

      return exists ? [{ '?column?': 1 }] : [];
    }

    if (normalized.startsWith('SELECT access FROM mechane.managed_command_grants WHERE')) {
      const workspace = queryParam(values, 0);
      const agent = queryParam(values, 1);
      const principal = queryParam(values, 2);
      const stored = grants.get(compositeKey([workspace, agent, principal]));

      return stored === undefined ? [] : [{ access: JSON.parse(stored) }];
    }

    if (normalized.startsWith('SELECT reference FROM mechane.credentials WHERE workspace_id = $1')) {
      const workspace = queryParam(values, 0);
      const references = queryStringArray(values, 1);

      return references
        .filter((reference) => credentials.has(compositeKey([workspace, reference])))
        .map((reference) => ({ reference }));
    }

    if (normalized.startsWith('SELECT reference,key_version,nonce,ciphertext FROM mechane.credentials WHERE')) {
      const workspace = queryParam(values, 0);
      const references = queryStringArray(values, 1);
      const rows: Array<Readonly<Record<string, unknown>>> = [];

      for (const reference of references) {
        const entry = credentials.get(compositeKey([workspace, reference]));

        if (entry !== undefined) {
          rows.push(entry);
        }
      }

      return rows;
    }

    if (normalized.startsWith('INSERT INTO mechane.managed_command_grants')) {
      const workspace = queryParam(values, 0);
      const agent = queryParam(values, 1);
      const principal = queryParam(values, 2);
      const serialized = queryParam(values, 3);

      grants.set(compositeKey([workspace, agent, principal]), serialized);

      return [];
    }

    if (normalized.startsWith('UPDATE mechane.managed_command_grants SET access=$4::jsonb')) {
      const workspace = queryParam(values, 0);
      const agent = queryParam(values, 1);
      const principal = queryParam(values, 2);
      const key = compositeKey([workspace, agent, principal]);
      const stored = grants.get(key);

      if (stored === undefined) {
        return [];
      }

      const grant: unknown = JSON.parse(stored);

      if (typeof grant !== 'object' || grant === null) {
        return [];
      }

      if (!('restrictedCommand' in grant) && !('restrictedCommandRevoked' in grant)) {
        return [];
      }

      grants.set(key, queryParam(values, 3));

      return [{ '?column?': 1 }];
    }

    if (normalized.startsWith('DELETE FROM mechane.managed_command_grants')) {
      const workspace = queryParam(values, 0);
      const agent = queryParam(values, 1);
      const principal = queryParam(values, 2);

      grants.delete(compositeKey([workspace, agent, principal]));

      return [];
    }

    if (normalized.startsWith('INSERT INTO mechane.audit_events')) {
      audits.push({ principal: queryParam(values, 2), action: queryParam(values, 4), target: queryParam(values, 5) });

      return [];
    }

    if (normalized.startsWith('UPDATE mechane.managed_work w SET effects_exposed=')) {
      const tokenHash = queryParam(values, 0);
      const session = queryParam(values, 1);
      const work = activeWorkByTokenHash.get(tokenHash);
      const record = sessions.get(session);

      if (work === undefined || record === undefined || work.session !== session) {
        return [];
      }

      return [
        {
          workspaceId: work.workspace,
          environmentId: ENVIRONMENT_ID,
          sessionId: session,
          workId: WORK_ID,
          generation: 1,
          agentId: record.agent,
        },
      ];
    }

    if (normalized.startsWith('SELECT policy,daily_cap_micros FROM mechane.workspaces')) {
      assert.equal(queryParam(values, 0), WORKSPACE_ID);
      return [{ policy: readiness.policy ?? ACTIVE_POLICY, daily_cap_micros: 0 }];
    }

    if (normalized.startsWith('SELECT s.agent_id,s.creator_id,s.configuration')) {
      const workspace = queryParam(values, 0);
      const sessionId = queryParam(values, 1);
      const record = sessions.get(sessionId);

      if (record === undefined || !record.isInstalled || record.workspace !== workspace) {
        return [];
      }

      return [{ agent_id: record.agent, creator_id: record.creator, tools: readiness.tools ?? [DEDICATED_TOOLSET] }];
    }

    if (normalized.startsWith('UPDATE mechane.exo_wake_grants g SET revoked_at=')) {
      if (Option.isSome(commandDigest) && values[3] !== WAKE_GRANT_ID) {
        isWakeRevoked = true;
      }

      return [];
    }

    if (normalized.startsWith('UPDATE mechane.exo_wake_grants SET command_digest=')) {
      const digest = queryParam(values, 3);

      if (
        isWakeRevoked ||
        values[2] !== WAKE_GRANT_ID ||
        (Option.isSome(commandDigest) && commandDigest.value !== digest)
      ) {
        return [];
      }

      commandDigest = Option.some(digest);

      return [{ id: WAKE_GRANT_ID }];
    }

    if (normalized.startsWith('SELECT command_digest FROM mechane.exo_wake_grants')) {
      return [{ command_digest: Option.getOrNull(commandDigest) }];
    }

    if (normalized.startsWith('SELECT o.id FROM mechane.exo_wake_grants')) {
      const expected = [
        WORKSPACE_ID,
        SESSION_ID,
        WAKE_GRANT_ID,
        WAKE_OCCURRENCE_ID,
        WAKE_RUN_ID,
        Option.getOrNull(commandDigest),
      ];

      return expected.every((value, index) => values[index] === value) ? [{ id: WAKE_OCCURRENCE_ID }] : [];
    }

    if (normalized.startsWith('SELECT g.access FROM mechane.managed_sessions s')) {
      const workspace = queryParam(values, 0);
      const session = queryParam(values, 1);
      const record = sessions.get(session);

      if (record === undefined || record.workspace !== workspace) {
        return [];
      }

      const agent = agents.get(compositeKey([workspace, record.agent]));

      if (agent === undefined || Option.isSome(agent.archivedAt) || agent.runtime !== record.runtimeMech) {
        return [];
      }

      const stored = grants.get(compositeKey([workspace, record.agent, record.creator]));

      return stored === undefined ? [] : [{ access: JSON.parse(stored) }];
    }

    assert.fail(`Unexpected SQL query in installed-command-access test: ${normalized}`);
  }

  const pool = openPool({ databaseUrl: TEST_DATABASE_URL, maxConnections: 1 });

  testContext.after(async () => {
    await pool.end();
  });

  testContext.mock.method(pool, 'query', async (text: string, values: ReadonlyArray<unknown> = []) => {
    const rows = runRows(text, values);

    return { rows, rowCount: rows.length };
  });

  const context: StoreContext = { client: pool, atomic: async (operation) => await operation(context) };

  return {
    context,
    setReadiness: (change) => {
      readiness = change;
    },
    hasMembership: ({ workspace, principal }) => memberships.has(compositeKey([workspace, principal])),
    readAudits: () => [...audits],
    readStoredGrant: () => {
      const key = compositeKey([WORKSPACE_ID, AGENT_ID, OIDC_ADMIN_PRINCIPAL_ID]);
      const stored = grants.get(key);

      return stored === undefined ? undefined : JSON.parse(stored);
    },
  };
}

void test(
  'OIDC admin without memberships row sets, reads, and resolves execution access for its own sessions',
  { timeout: TEST_TIMEOUT_MS },
  async (testContext) => {
    const database = await createSeededDatabase(testContext);
    const commandAccess = createInstalledCommandAccess(database.context, TEST_KEYRING);
    const oidcAdminScope = { workspaceId: WORKSPACE_ID, principalId: OIDC_ADMIN_PRINCIPAL_ID, isAdmin: true };

    assert.equal(database.hasMembership({ workspace: WORKSPACE_ID, principal: OIDC_ADMIN_PRINCIPAL_ID }), false);

    const initial = await commandAccess.get({
      scope: oidcAdminScope,
      agentId: AGENT_ID,
      granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
    });

    assert.equal(initial, null);

    const saved = await commandAccess.set({
      scope: oidcAdminScope,
      agentId: AGENT_ID,
      granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
      access: { variables: { NODE_ENV: 'production', LOG_LEVEL: 'info' }, secrets: { GITHUB_TOKEN: SECRET_REF } },
    });

    assert.deepEqual(saved, {
      variables: { NODE_ENV: 'production', LOG_LEVEL: 'info' },
      secrets: { GITHUB_TOKEN: SECRET_REF },
    });

    const loaded = await commandAccess.get({
      scope: oidcAdminScope,
      agentId: AGENT_ID,
      granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
    });

    assert.deepEqual(loaded, saved);
    assert.deepEqual(database.readAudits(), [
      {
        principal: OIDC_ADMIN_PRINCIPAL_ID,
        action: 'managed-command-grant.saved',
        target: auditTargetKey({ agent: AGENT_ID, principal: OIDC_ADMIN_PRINCIPAL_ID }),
      },
    ]);

    const resolved = await commandAccess.resolve({ sessionId: SESSION_ID, token: WORK_TOKEN });

    assert.equal(resolved.workspaceId, WORKSPACE_ID);
    assert.deepEqual(resolved.environment.variables, {
      NODE_ENV: 'production',
      LOG_LEVEL: 'info',
      MECHANE_WORKSPACE_ID: WORKSPACE_ID,
      MECHANE_AGENT_ID: AGENT_ID,
      MECHANE_SESSION_ID: SESSION_ID,
    });
    assert.equal(Record.keys(resolved.environment.secrets).length, 1);

    const secret = resolved.environment.secrets['GITHUB_TOKEN'];

    assert.ok(secret !== undefined);
    assert.equal(Redacted.value(secret), SECRET_VALUE);
  },
);

void test('direct grant installation and inspection enforce the same tool and workspace policy', async (testContext) => {
  const { context, setReadiness } = await createSeededDatabase(testContext);
  const commandAccess = createInstalledCommandAccess(context, TEST_KEYRING);
  const target = {
    scope: { workspaceId: WORKSPACE_ID, principalId: OIDC_ADMIN_PRINCIPAL_ID, isAdmin: true },
    agentId: AGENT_ID,
    granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
  };
  const command = { sessionId: ManagedSessionId.make(SESSION_ID), script: 'true', secrets: {} };
  const access = { variables: {}, secrets: {}, restrictedCommand: { ...command, exoWakeGrantId: WAKE_GRANT_ID } };
  const wake = { workspaceId: WORKSPACE_ID, sessionId: SESSION_ID, grantId: WAKE_GRANT_ID };
  const disabled = { ...APPROVED_BASH, enabled: false };
  const ask = { ...APPROVED_BASH, permission_policy: { type: 'always_ask' } };
  const other = { name: 'read', enabled: true };
  const extra = { type: 'custom', name: 'extra' };
  const blocked: ReadonlyArray<Readiness> = [
    { tools: [] },
    { tools: [DEDICATED_TOOLSET, extra] },
    { tools: [{ ...DEDICATED_TOOLSET, default_config: { enabled: true } }] },
    ...[[disabled], [ask], [APPROVED_BASH, other], [APPROVED_BASH, disabled]].map((configs) => ({
      tools: [{ ...DEDICATED_TOOLSET, configs }],
    })),
    { policy: { ...ACTIVE_POLICY, isSuspended: true } },
    { policy: { ...ACTIVE_POLICY, hasSandboxes: false } },
    { policy: { ...ACTIVE_POLICY, machines: 0 } },
  ];

  setReadiness({ tools: [] });
  await commandAccess.set({ ...target, access: { ...access, restrictedCommand: command } });

  for (const change of blocked) {
    setReadiness(change);
    await assert.rejects(commandAccess.set({ ...target, access }), RequestInvalid);
  }

  setReadiness({});
  await assert.rejects(commandAccess.set({ ...target, access, replaceGrantId: null }), RequestInvalid);
  await commandAccess.set({ ...target, access: null });
  await commandAccess.set({ ...target, access, replaceGrantId: null });
  await assert.rejects(commandAccess.set({ ...target, access, replaceGrantId: WAKE_OCCURRENCE_ID }), RequestInvalid);
  assert.equal(await readWakeCommandDigest(context, wake), computeExecutionAccessDigest(access));

  for (const change of blocked) {
    setReadiness(change);
    await assert.rejects(readWakeCommandDigest(context, wake), KeyUnrecognized);
  }
});

void test(
  'restricted command credentials require opt-in and a live grant for the exact installed session',
  { timeout: TEST_TIMEOUT_MS },
  async (testContext) => {
    const database = await createSeededDatabase(testContext);
    const commandAccess = createInstalledCommandAccess(database.context, TEST_KEYRING);
    const target = {
      scope: { workspaceId: WORKSPACE_ID, principalId: OIDC_ADMIN_PRINCIPAL_ID, isAdmin: true },
      agentId: AGENT_ID,
      granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
    };
    const restrictedCommand = {
      sessionId: ManagedSessionId.make(SESSION_ID),
      script: 'test -n "$GITHUB_TOKEN"',
      secrets: { GITHUB_TOKEN: SECRET_REF },
    };
    const access = { variables: {}, secrets: {}, restrictedCommand };

    await assert.rejects(
      commandAccess.set({
        ...target,
        access: {
          ...access,
          restrictedCommand: { ...restrictedCommand, sessionId: ManagedSessionId.make(NON_INSTALLED_SESSION_ID) },
        },
      }),
      RequestInvalid,
    );

    await commandAccess.set({ ...target, access });

    assert.equal(Schema.is(LEGACY_GRANT)(database.readStoredGrant()), false);

    function forbidden(error: unknown): boolean {
      return error instanceof ManagedStoreError && error.status === HttpStatusCode.Forbidden;
    }

    const request = { sessionId: SESSION_ID, token: WORK_TOKEN };

    await assert.rejects(commandAccess.resolve(request), forbidden);
    await assert.rejects(
      commandAccess.resolve({
        sessionId: SECOND_SESSION_ID,
        token: SECOND_WORK_TOKEN,
        supportsRestrictedCommand: true,
      }),
      forbidden,
    );

    const resolved = await commandAccess.resolve({ ...request, supportsRestrictedCommand: true });
    const command = resolved.environment.restrictedCommand;

    assert.deepEqual(resolved.environment.secrets, {});
    assert.equal(command?.script, restrictedCommand.script);

    const credential = command?.secrets['GITHUB_TOKEN'];

    assert.ok(credential !== undefined);
    assert.equal(Redacted.value(credential), SECRET_VALUE);

    const direct = { ...restrictedCommand, exoWakeGrantId: WAKE_GRANT_ID };
    const pinned = { ...access, restrictedCommand: direct };
    await commandAccess.set({ ...target, access: pinned });

    const wakeTarget = { workspaceId: WORKSPACE_ID, sessionId: SESSION_ID, grantId: WAKE_GRANT_ID };
    const digest = computeExecutionAccessDigest(pinned);
    const wakeCommand = {
      grantId: WAKE_GRANT_ID,
      commandDigest: digest,
      occurrenceId: WAKE_OCCURRENCE_ID,
      runId: WAKE_RUN_ID,
    };
    const installedRequest = { ...request, supportsRestrictedCommand: true };

    assert.equal(await readWakeCommandDigest(database.context, wakeTarget), digest);
    await assert.rejects(commandAccess.resolve(installedRequest), forbidden);
    await assert.rejects(
      commandAccess.resolve({ ...installedRequest, wakeCommand: { ...wakeCommand, runId: WAKE_OCCURRENCE_ID } }),
      forbidden,
    );
    await assert.rejects(
      commandAccess.set({ ...target, access: { ...pinned, variables: { REVISION: 'changed' } } }),
      RequestInvalid,
    );

    const activated = await commandAccess.resolve({ ...installedRequest, wakeCommand });
    assert.equal(activated.environment.restrictedCommand?.runId, WAKE_RUN_ID);
    assert.deepEqual(activated.environment.secrets, {});

    await commandAccess.set({ ...target, access: null });

    await assert.rejects(commandAccess.set({ ...target, access: pinned }), RequestInvalid);
    await assert.rejects(readWakeCommandDigest(database.context, wakeTarget), KeyUnrecognized);
    await assert.rejects(commandAccess.resolve({ ...installedRequest, wakeCommand }), forbidden);

    assert.equal(await commandAccess.get(target), null);
    assert.equal(Schema.is(LEGACY_GRANT)(database.readStoredGrant()), false);
    await assert.rejects(commandAccess.resolve(request), forbidden);

    await commandAccess.set({ ...target, access: null });

    await assert.rejects(commandAccess.resolve({ ...request, supportsRestrictedCommand: true }), forbidden);
  },
);

void test(
  'installed command access validates credentials, variables, archived agents, workspace principals, and operator ownership',
  { timeout: TEST_TIMEOUT_MS },
  async (testContext) => {
    const database = await createSeededDatabase(testContext);
    const commandAccess = createInstalledCommandAccess(database.context, TEST_KEYRING);
    const oidcAdminScope = { workspaceId: WORKSPACE_ID, principalId: OIDC_ADMIN_PRINCIPAL_ID, isAdmin: true };
    const nonAdminOidcScope = { workspaceId: WORKSPACE_ID, principalId: OIDC_ADMIN_PRINCIPAL_ID, isAdmin: false };
    const ownerScope = { workspaceId: WORKSPACE_ID, principalId: OWNER_MEMBER_PRINCIPAL_ID, isAdmin: false };

    await assert.rejects(
      commandAccess.set({
        scope: oidcAdminScope,
        agentId: AGENT_ID,
        granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
        access: { variables: {}, secrets: { MISSING_SECRET: 'unknown-credential-ref' } },
      }),
      (error: unknown) =>
        error instanceof RequestInvalid &&
        error.reason === 'configuration references a credential that is not present in this workspace',
    );

    await assert.rejects(
      commandAccess.set({
        scope: oidcAdminScope,
        agentId: AGENT_ID,
        granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
        access: { variables: { PATH: '/tmp/hijack' }, secrets: {} },
      }),
      (error: unknown) => error instanceof RequestInvalid && error.reason === 'Invalid command access configuration',
    );

    await assert.rejects(
      commandAccess.set({
        scope: oidcAdminScope,
        agentId: ARCHIVED_AGENT_ID,
        granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
        access: { variables: { APP_MODE: 'test' }, secrets: {} },
      }),
      (error: unknown) =>
        error instanceof RequestInvalid && error.reason === 'Archived agents cannot receive command grants',
    );

    await assert.rejects(
      commandAccess.get({
        scope: oidcAdminScope,
        agentId: 'agent_missing',
        granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
      }),
      (error: unknown) => error instanceof ManagedStoreError && error.status === HttpStatusCode.NotFound,
    );

    await assert.rejects(
      commandAccess.get({ scope: oidcAdminScope, agentId: AGENT_ID, granteePrincipalId: OUTSIDER_PRINCIPAL_ID }),
      (error: unknown) =>
        error instanceof RequestInvalid &&
        error.reason === 'The agent and command grantee must belong to this workspace',
    );

    await assert.rejects(
      commandAccess.get({ scope: nonAdminOidcScope, agentId: AGENT_ID, granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID }),
      (error: unknown) => error instanceof WorkspaceNotFound,
    );

    const grantedByOwner = await commandAccess.set({
      scope: ownerScope,
      agentId: AGENT_ID,
      granteePrincipalId: OIDC_ADMIN_PRINCIPAL_ID,
      access: { variables: { FROM_OWNER: 'yes' }, secrets: { GITHUB_TOKEN: SECRET_REF } },
    });

    assert.deepEqual(grantedByOwner, { variables: { FROM_OWNER: 'yes' }, secrets: { GITHUB_TOKEN: SECRET_REF } });
  },
);

void test(
  'computeExecutionAccessDigest is deterministic across key order and migration 32 preserves member removal cleanup',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const digestA = computeExecutionAccessDigest({
      variables: { ZETA: '2', ALPHA: '1' },
      secrets: { TOKEN_B: 'ref-b', TOKEN_A: 'ref-a' },
    });
    const digestB = computeExecutionAccessDigest({
      variables: { ALPHA: '1', ZETA: '2' },
      secrets: { TOKEN_A: 'ref-a', TOKEN_B: 'ref-b' },
    });
    const digestC = computeExecutionAccessDigest({
      variables: { ALPHA: '1', ZETA: '3' },
      secrets: { TOKEN_A: 'ref-a', TOKEN_B: 'ref-b' },
    });

    assert.match(digestA, SHA256_DIGEST_PATTERN);
    assert.equal(digestA, digestB);
    assert.notEqual(digestA, digestC);

    assert.ok(commandGrantPrincipalsMigrationSql.includes('DROP CONSTRAINT IF EXISTS'));
    assert.ok(commandGrantPrincipalsMigrationSql.includes('REFERENCES mechane.principals(id) ON DELETE CASCADE'));
    assert.ok(commandGrantPrincipalsMigrationSql.includes('AFTER DELETE ON mechane.memberships'));
  },
);
