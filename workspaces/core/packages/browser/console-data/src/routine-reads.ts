import { Routine } from '@mechane/protocol';
import { ManagedAgentId, RoutineId } from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import { Option, Result, Schema } from 'effect';
import type { ConsoleApi } from './api.ts';
import { upsertRows } from './collections.ts';
import type { CanonicalTables, CanonicalWriter } from './collections.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import type { ReadReceipt, ReadRequest } from './requests.ts';

type RoutineRead = {
  readonly api: ConsoleApi;
  readonly workspaceId: WorkspaceId;
  readonly request: ReadRequest<'routines'>;
  readonly signal: AbortSignal;
  readonly tables: CanonicalTables;
  readonly writeRows: CanonicalWriter;
};

export async function loadRoutineRead({
  api,
  workspaceId,
  request,
  signal,
  tables,
  writeRows,
}: RoutineRead): Promise<Result.Result<ReadReceipt, ManagedResourceMismatch>> {
  const agentId = ManagedAgentId.make(request.agentId);

  const afterId = request.page === null ? undefined : RoutineId.make(request.page);

  const result = await api(
    'listRoutines',
    { workspaceId, agentId, ...(afterId === undefined ? {} : { afterId }) },
    signal,
  );

  if (result.items.some((routine) => routine.workspaceId !== workspaceId || routine.agentId !== agentId)) {
    return Result.fail(new ManagedResourceMismatch({}));
  }

  const encode = Schema.encodeSync(Routine);
  const rows = result.items.map((routine) => ({ key: routine.routineId, value: encode(routine) }));

  await writeRows({ signal, collections: [tables.routines], write: () => upsertRows(tables.routines, rows) });

  const receipt = {
    id: request.id,
    kind: request.kind,
    keys: rows.map((row) => row.key),
    hasMore: Option.isSome(result.nextCursor),
    nextPage: Option.getOrNull(result.nextCursor),
  } satisfies ReadReceipt;

  return Result.succeed(receipt);
}
