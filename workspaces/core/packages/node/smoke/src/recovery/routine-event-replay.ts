import { catalog, Routine, WorkspaceList } from '@mechane/protocol';
import { HttpHeader, HttpStatusCode, RoutineId, RoutineOccurrenceId } from '@mechane/records';
import { runCli, runCliFailure } from '@mechane/testing';
import type { createAccount, createManagedContext, ScenarioInput } from '@mechane/testing';
import { Option } from 'effect';
import assert from 'node:assert/strict';

type Session = Awaited<ReturnType<typeof createManagedContext>>;
type Account = Awaited<ReturnType<typeof createAccount>>;

export async function checkRoutineReplay({
  stack,
  context,
  outsider,
}: Pick<ScenarioInput, 'stack'> & { readonly context: Session; readonly outsider: Account }) {
  const { session, account, client } = context;
  const spaces = await runCli({ stack, account, args: ['workspace', 'list'], schema: WorkspaceList });
  const workspace = spaces.workspaces.find((space) => space.name === 'Softmax');

  assert.ok(workspace !== undefined);

  const workspaceId = workspace.id;

  async function call(words: ReadonlyArray<string>) {
    return await runCli({ stack, account, schema: Routine, args: ['routine', ...words, '--workspace', workspaceId] });
  }

  const routineId = RoutineId.make(crypto.randomUUID());
  const occurrenceId = RoutineOccurrenceId.make(crypto.randomUUID());

  const input = [
    'create',
    '--routine-id',
    routineId,
    '--session-id',
    session.id,
    '--name',
    'Test a session wake',
    '--instructions',
    'Read occurrence {{occurrence_id}}',
    '--interval-minutes',
    '60',
  ];

  const foreignSession = await runCliFailure({
    stack,
    account,
    args: ['routine', ...input, '--workspace', account.workspaceId],
  });

  assert.equal(foreignSession.code, 'RequestInvalid');

  const created = await call(input);

  assert.equal(created.routineId, routineId);

  const replayed = await call(input);

  assert.equal(replayed.routineId, routineId);

  const paused = await call(['pause', routineId]);

  assert.equal(paused.isPaused, true);

  const retry = ['run', routineId, '--occurrence-id', occurrenceId];
  const first = await call(retry);

  assert.ok(Option.isSome(first.lastDeliveredAt));

  const again = await call(retry);

  assert.equal(Option.getOrThrow(again.lastOccurrenceId), occurrenceId);

  const found = await client.beta.sessions.events.list(session.id, { types: ['user.message'], limit: 100 });
  const matches = found.data.filter((event) => JSON.stringify(event).includes(occurrenceId));

  assert.equal(matches.length, 1);

  const resumed = await call(['resume', routineId]);

  assert.equal(resumed.isPaused, false);

  const denied = await runCliFailure({
    stack,
    account: outsider,
    args: ['routine', 'show', routineId, '--workspace', workspace.id],
  });

  assert.equal(denied.code, 'WorkspaceSelectionRefused');

  const path = catalog.showRoutine.path.replace(':workspace_id', workspace.id).replace(':routine_id', routineId);
  const url = new URL(path, stack.origin);
  const foreign = await fetch(url, { headers: { [HttpHeader.Authorization]: `Bearer ${outsider.token}` } });

  assert.equal(foreign.status, HttpStatusCode.NotFound);
}
