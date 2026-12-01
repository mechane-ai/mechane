import { decodeRoutine } from '@mechane/console-data';
import type { ConsoleData, ReadReceipt, ReadRequest, RoutineRow } from '@mechane/console-data';
import { useCollectionRead } from './reads.ts';

function routinePage(rows: ReadonlyArray<RoutineRow>, receipt: ReadReceipt) {
  return { items: rows.map(decodeRoutine), next: receipt.nextPage ?? null };
}

export function useRoutines(data: ConsoleData, request: ReadRequest<'routines'>) {
  return useCollectionRead({ data, request, collection: data.collections.routines, project: routinePage });
}
