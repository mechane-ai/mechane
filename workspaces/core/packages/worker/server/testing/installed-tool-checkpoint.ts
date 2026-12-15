import { HttpHeader, HttpMethod, HttpStatusCode, RecordId } from '@mechane/records';
import { INSTALLED_TOOL_CHECKPOINT, installedComputerPath, SandboxCheckpointResult } from '@mechane/sandbox-wire';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitInstalledToolCheckpoint } from '../src/managed/installed-tool-checkpoint.ts';

type Checkpoint = Parameters<typeof submitInstalledToolCheckpoint>[0];
type Stop = Parameters<Checkpoint['worker']['stop']>[0];
type Observation = { readonly response: Response; readonly stops: ReadonlyArray<Stop> };

const grant = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  environmentId: 'env_test',
  sessionId: 'sesn_test',
  agentId: 'agent_test',
  workId: 'work_test',
  generation: 1,
} as const;

const rejected = { status: HttpStatusCode.PreconditionFailed } as const;
const failed = SandboxCheckpointResult.cases.Failed.make({ reason: 'private workspace failure' });
const generation = RecordId.make('412a2e55-bb78-489d-b9e9-208e0abbab44');
const committed = SandboxCheckpointResult.cases.Committed.make({ generation });

async function sendCheckpoint(reply: Response, current: Checkpoint['grant']): Promise<Observation> {
  const path = installedComputerPath({ ...grant, resource: INSTALLED_TOOL_CHECKPOINT });
  const request = new Request(new URL(path, 'https://mechane.example.test'), {
    method: HttpMethod.Post,
    headers: { [HttpHeader.Authorization]: 'Bearer fixture' },
    body: JSON.stringify({ toolId: 'tool_test' }),
  });

  const stops: Array<Stop> = [];
  const response = await submitInstalledToolCheckpoint({
    request,
    grant,
    submit: async () => reply,
    worker: {
      allocations: {
        authorizeComputer: async ({ token, sessionId, access }) =>
          token === 'fixture' && sessionId === grant.sessionId && access === 'tool' ? current : null,
      },
      digestWorkToken: (token) => `digest-${token}`,
      stop: async (command) => {
        stops.push(command);

        return null;
      },
    },
  });

  return { response, stops };
}

void test(
  'a terminal checkpoint rejection requests graceful recovery of the submitting lease',
  { timeout: 5000 },
  async () => {
    const { response, stops } = await sendCheckpoint(Response.json(failed, rejected), grant);
    const { workspaceId, environmentId, workId } = grant;

    assert.deepEqual(stops, [{ workspaceId, environmentId, workId, tokenHash: 'digest-fixture', shouldForce: false }]);
    assert.equal(response.status, HttpStatusCode.PreconditionFailed);
    assert.equal(await response.text(), '');
  },
);

void test('a delayed checkpoint rejection cannot stop a replacement allocation', { timeout: 5000 }, async () => {
  const { stops } = await sendCheckpoint(Response.json(failed, rejected), {
    ...grant,
    generation: grant.generation + 1,
  });

  assert.deepEqual(stops, []);
});

void test('an unrelated precondition error leaves the worker running', { timeout: 5000 }, async () => {
  const { stops } = await sendCheckpoint(new Response('unrelated refusal', rejected), grant);

  assert.deepEqual(stops, []);
});

void test('only a verified generation permits tool result publication', { timeout: 5000 }, async () => {
  const invalid = [
    new Response('private gateway reply'),
    Response.json(failed),
    Response.json({ ...committed, generation: 'invalid' }),
    Response.json(committed, { status: HttpStatusCode.PartialContent }),
  ];

  for (const reply of invalid) {
    await assert.rejects(sendCheckpoint(reply, grant), { status: HttpStatusCode.BadGateway });
  }

  const { response, stops } = await sendCheckpoint(Response.json({ ...committed, private: 'internal' }), grant);

  assert.equal(response.status, HttpStatusCode.Ok);
  assert.deepEqual(await response.json(), committed);
  assert.deepEqual(stops, []);
});
