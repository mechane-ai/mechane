import { openPool } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { RequestConflict } from '@mechane/protocol';
import { HttpStatusCode, ManagedSessionId } from '@mechane/records';
import { Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createInstalledDispatchStore } from '../src/store/managed/installed-dispatch.ts';

const TEST_TIMEOUT_MS = 5000;

type DispatchFixture = {
  readonly client: ReturnType<typeof openPool>;
  readonly dispatch: ReturnType<typeof createInstalledDispatchStore>;
};

function dispatchFixture(context: TestContext): DispatchFixture {
  const client = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
  const store: StoreContext = { client, atomic: async (operation) => await operation(store) };

  context.after(async () => await client.end());

  return { client, dispatch: createInstalledDispatchStore(store) };
}

void test(
  'a paused recovery cannot be bypassed by a resume or session exception',
  { timeout: TEST_TIMEOUT_MS },
  async (context) => {
    const { client, dispatch } = dispatchFixture(context);
    const actor = { workspaceId: 'workspace', principalId: 'owner' };
    const held = { hold: { allowed_session_id: null }, revision: 1, role: 'owner' };
    const recovery = {
      trusted_issuer: 'https://issuer.example',
      agent_ids: ['agent_test'],
      since: '2026-12-01T00:00:00Z',
      paused: true,
    };

    context.mock.method(client, 'query', async () => ({ rows: [{ ...held, recovery }], rowCount: 1 }));

    const exception = Option.some({ allowedSessionId: Option.some(ManagedSessionId.make('sesn_test')) });

    await assert.rejects(dispatch.set({ ...actor, hold: Option.none(), revision: held.revision }), RequestConflict);
    await assert.rejects(dispatch.set({ ...actor, hold: exception, revision: held.revision }), RequestConflict);
    await assert.rejects(dispatch.finishRecovery({ ...actor, revision: 0 }), RequestConflict);
  },
);

void test(
  'signed delivery distinguishes an ended session from a live session held for recovery',
  { timeout: TEST_TIMEOUT_MS },
  async (context) => {
    const { client, dispatch } = dispatchFixture(context);
    const origin = { issuer: 'https://issuer.example', contextId: 'delivery', sourceMs: 1 };
    const scope = { workspaceId: 'workspace', principalId: 'sender', isAdmin: false, origin };
    const delivery = { scope, sessionId: 'sesn_test' };
    const responses = [[{ isAllowed: false, isTerminated: true }], [{ isAllowed: false, isTerminated: false }], []];

    context.mock.method(client, 'query', async () => ({ rows: responses.shift() }));

    // Nexus rotates the session only for a recognized terminal response.
    await assert.rejects(dispatch.requireOrigin(delivery), {
      status: HttpStatusCode.BadRequest,
      message: /session has ended/iu,
    });
    await assert.rejects(dispatch.requireOrigin(delivery), { status: HttpStatusCode.UnprocessableEntity });
    await assert.rejects(dispatch.requireOrigin(delivery), { status: HttpStatusCode.NotFound });
  },
);
