import { defineTableSection, tableColumns, tableSectionsSurface } from '@mechane-ai/elements/collections';
import type { InstalledCallDiagnostic } from '@mechane/protocol';
import { DateTime, Option } from 'effect';
import { consoleTimestampOptions } from '../record-time.ts';

const kinds = { worker: 'Worker', mcp: 'MCP', custom: 'Custom', none: 'None', unknown: 'Unknown' } as const;
const stages = {
  held: 'Dispatch held',
  approval: 'Awaiting approval',
  result: 'Awaiting result',
  complete: 'Complete',
  none: null,
  unknown: 'Stage unknown',
} as const;
const exposures = { exposed: 'Exposed', unexposed: 'Unexposed', none: 'None', unknown: 'Unknown' } as const;
const outcomes = { recorded: 'Recorded', saved: 'Saved', none: 'None', unknown: 'Unknown' } as const;

function yesNo(answer: Option.Option<boolean>): string {
  return Option.isNone(answer) ? 'Unknown' : answer.value ? 'Yes' : 'No';
}

export function threadCalls(calls: ReadonlyArray<InstalledCallDiagnostic>) {
  return tableSectionsSurface({
    sections: [
      defineTableSection<InstalledCallDiagnostic>({
        id: 'thread-calls',
        title: 'Current call by thread',
        data: calls,
        hideHeaders: false,
        emptyLabel: 'Thread state unknown',
        getRowId: (row) => Option.getOrNull(row.threadId) ?? row.thread,
        rowAction: { kind: 'static', reason: 'Opening a conversation could wake the session.' },
        columns: [
          tableColumns.primary({
            id: 'thread',
            label: 'Thread',
            text: (row) => (row.thread === 'primary' ? 'Primary' : 'Delegated'),
            secondary: (row) => Option.getOrNull(row.threadId),
          }),
          tableColumns.text({
            id: 'call',
            label: 'Call',
            width: 144,
            text: (row) => kinds[row.kind],
            secondary: (row) => stages[row.stage],
          }),
          tableColumns.text({ id: 'needed', label: 'Needs computer', text: (row) => yesNo(row.needsComputer) }),
          tableColumns.text({
            id: 'dispatch',
            label: 'Dispatch started',
            text: (row) => yesNo(row.hasStartedDispatch),
          }),
          tableColumns.text({ id: 'effects', label: 'Effects', text: (row) => exposures[row.exposure] }),
          tableColumns.text({ id: 'outcome', label: 'Outcome', text: (row) => outcomes[row.outcome] }),
          tableColumns.timestamp({
            id: 'requested',
            label: 'Requested (UTC)',
            ms: (row) => Option.getOrNull(Option.map(row.requestedAt, DateTime.toEpochMillis)),
            ...consoleTimestampOptions,
            fallback: 'Not recorded',
          }),
        ],
      }),
    ],
  });
}
