import { Muted } from '@mechane-ai/elements';
import { detailItems, Details } from '@mechane-ai/elements/collections';
import type { DetailItem } from '@mechane-ai/elements/collections';
import type { ConsoleSessionComputer } from '@mechane/protocol';
import { Option } from 'effect';
import type { ReactNode } from 'react';

type Computer = ConsoleSessionComputer;

function phaseLabel(phase: Option.Option<string>): string {
  const value = Option.getOrNull(phase);

  return value === null ? 'Not recorded' : value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ');
}

const startupFailures = {
  tool_preparation_failed: 'Tool setup failed',
  provider_start_failed: 'The provider could not start the computer',
  startup_deadline_exceeded: 'Startup timed out',
  workspace_restore_failed: 'Workspace restore failed',
  guest_exited_during_startup: 'The guest exited during startup',
} satisfies Record<Option.Option.Value<Computer['lastStartupFailure']>, string>;

const statuses = {
  empty: 'No active computer or saved workspace',
  external: 'External worker',
  starting: 'Starting',
  ready: 'Ready',
  sleeping: 'Sleeping',
  recovery_required: 'Recovery required',
  unavailable: 'Status unavailable',
} satisfies Record<Computer['status'], string>;

const queueMessages = {
  empty: 'No queued work for this session.',
  queued: 'Waiting for the scheduler to assign a computer.',
  workspace_full: 'Waiting for a computer. This workspace has reached its limit.',
  installation_full: 'Waiting for a computer. All computers in this installation are reserved.',
  disabled: 'Computer execution is disabled for this workspace or installation.',
  recovering: 'Waiting for the previous worker’s results to be reconciled.',
} satisfies Record<Option.Option.Value<Computer['queue']>, string>;

const allocations = { active: 'Active', releasing: 'Releasing', released: 'Released' };
type ComputerRow = (computer: Computer) => DetailItem;

const allocationRows: ReadonlyArray<ComputerRow> = [
  ({ status }) => detailItems.text('Computer', statuses[status]),
  ({ allocation }) =>
    detailItems.text('Allocation', Option.isSome(allocation) ? allocations[allocation.value] : 'Not recorded'),
  ({ generation }) => detailItems.text('Allocation generation', Option.getOrNull(generation) ?? 'Not recorded'),
];

const reportRows: ReadonlyArray<ComputerRow> = [
  ...allocationRows,
  ({ phase }) => detailItems.text('Maintenance', phaseLabel(phase)),
  ({ startupPhase }) => detailItems.text('Last startup phase', phaseLabel(startupPhase)),
  ({ lastStartupFailure }) =>
    detailItems.text(
      'Last startup failure',
      Option.isSome(lastStartupFailure) ? startupFailures[lastStartupFailure.value] : 'None recorded',
    ),
  ({ stopPhase }) => detailItems.text('Last stop phase', phaseLabel(stopPhase)),
  ({ isCheckpointing }) => detailItems.text('Workspace save', isCheckpointing ? 'In progress' : 'Idle'),
  ({ hasSaveFailure }) => detailItems.text('Save failure', hasSaveFailure ? 'Recorded' : 'None recorded'),
];

export const sessionComputerRowCount = reportRows.length;

export function SessionComputerDetails({ computer }: { readonly computer: Computer }): ReactNode {
  if (computer.status === 'external') {
    return <Muted>This session uses an external worker. Check its status with the environment operator.</Muted>;
  }

  const queue = Option.getOrNull(computer.queue);

  if (Option.isNone(computer.allocation)) {
    const message = queue === null ? 'No computer allocation recorded for this session.' : queueMessages[queue];

    return <Muted>{message}</Muted>;
  }

  const rows = computer.status === 'unavailable' ? allocationRows : reportRows;

  const items = rows.map((row) => row(computer));

  if (queue !== null && queue !== 'empty') {
    items.unshift(detailItems.text('Queue', queueMessages[queue]));
  }

  return <Details items={items} />;
}
