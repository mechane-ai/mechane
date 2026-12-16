import { detailItems, detailsSurface } from '@mechane-ai/elements/collections';
import type { DetailItem } from '@mechane-ai/elements/collections';
import type { PageRead } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';
import type { PageActions, PageBody, RecordBack, StatusSpec } from '@mechane-ai/elements/layout';
import type { ConsoleSessionComputer } from '@mechane/protocol';
import { DateTime, Duration, Option } from 'effect';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { preciseTimeLabel } from '../format.ts';
import { nextStep } from './computer-recovery.ts';
import type { ComputerReport as Report } from './computer-recovery.ts';
import { threadCalls } from './thread-calls.ts';

type Computer = ConsoleSessionComputer;
type Diagnostics = Option.Option.Value<Computer['diagnostics']>;
type Inspection = Option.Option.Value<Diagnostics['inspection']>;
const startupFailures = {
  tool_preparation_failed: 'Tool setup failed',
  provider_start_failed: 'The provider could not start the computer',
  startup_deadline_exceeded: 'Startup timed out',
  workspace_restore_failed: 'Workspace restore failed',
  guest_exited_during_startup: 'The guest exited during startup',
} satisfies Record<Option.Option.Value<Computer['lastStartupFailure']>, string>;

const statuses = {
  empty: 'No computer allocated',
  external: 'External worker',
  starting: 'Starting',
  ready: 'Ready',
  sleeping: 'Sleeping',
  recovery_required: 'Recovery required',
  unavailable: 'Status unavailable',
} satisfies Record<Computer['status'], string>;

const presence = { present: 'Present', absent: 'Absent', unknown: 'Unknown' } as const;
const ARCHIVE_RECOVERY =
  'Preserve the live home directory. Observed bytes are a lower bound. Retrying the same archive at the same limit will fail again.';

const queueMessages = {
  empty: 'No queued work for this session.',
  queued: 'Waiting for the scheduler to assign a computer.',
  workspace_full: 'Waiting for a computer. This workspace has reached its limit.',
  installation_full: 'Waiting for a computer. All computers in this installation are reserved.',
  dispatch_held: 'A workspace owner paused computer dispatch for this session.',
  disabled: 'Computer execution is disabled for this workspace or installation.',
  recovering: 'Waiting for the previous worker’s results to be reconciled.',
} satisfies Record<Option.Option.Value<Computer['queue']>, string>;

const failures = {
  permission: 'Permission denied',
  unreadable: 'Unreadable files',
  staging_disk: 'Staging disk failure',
  tar_limit: 'Tar archive limit reached',
  gzip_limit: 'Gzip archive limit reached',
  writer_freeze: 'Could not pause writers',
  generation_conflict: 'Generation conflict',
  guest_refusal: 'Guest refused the save',
  transport: 'Transfer connection failed',
  upload: 'Upload failed',
  manifest: 'Manifest verification failed',
  timeout: 'Save timed out',
  unknown: 'Unknown cause',
} satisfies Record<Option.Option.Value<Inspection['failureClass']>, string>;

function label(value: Option.Option<string>): string {
  const text = Option.getOrUndefined(value);

  return text === undefined ? 'Not recorded' : text.charAt(0).toUpperCase() + text.slice(1).replaceAll('_', ' ');
}

function timestamp(name: string, value: Option.Option<DateTime.Utc>): DetailItem {
  return detailItems.text(name, Option.isSome(value) ? preciseTimeLabel(value.value) : 'Not recorded');
}

function identifier(name: string, value: Option.Option<string>): DetailItem {
  return detailItems.copyId(name, Option.getOrNull(value), { fallback: 'Not recorded' });
}

function status({ computer }: Report): StatusSpec {
  const blocked = computer.status === 'recovery_required' || computer.status === 'unavailable';

  return { label: statuses[computer.status], tone: blocked ? 'warning' : 'neutral' };
}

function reachedArchiveLimit(inspection: Inspection): boolean {
  const cause = Option.getOrNull(inspection.failureClass);

  return cause === 'tar_limit' || cause === 'gzip_limit';
}

function ownerSummary(diagnostics: Diagnostics, report: Report): ReadonlyArray<DetailItem> {
  const observation = Option.getOrUndefined(diagnostics.inspection);
  const exposed = Option.getOrNull(diagnostics.hasExposedEffects);
  const outcome = report.receipt;
  const fields = [
    detailItems.text('Allocation provider', Option.getOrNull(diagnostics.provider), { fallback: 'Unknown' }),
    detailItems.text('Guest presence', observation === undefined ? 'Unknown' : presence[observation.presence]),
    detailItems.text(
      'Provider observation',
      observation === undefined ? 'Unknown' : preciseTimeLabel(observation.observedAt),
    ),
    detailItems.text(
      'Work exposed to effects',
      exposed === null ? 'Unknown' : exposed ? 'Yes · reconcile each call' : 'No',
    ),
  ];

  if (observation !== undefined) {
    fields.push(detailItems.text('Active work', observation.hasActiveWork ? 'Yes' : 'No'));
    if (Option.isSome(observation.failureClass)) {
      fields.push(detailItems.text('Required save failure', failures[observation.failureClass.value]));
    }
    if (reachedArchiveLimit(observation) && observation.presence !== 'absent') {
      fields.push(detailItems.text('Archive recovery', ARCHIVE_RECOVERY));
    }
  }

  if (report.uncertainId !== undefined) {
    fields.push(detailItems.copyId('Unconfirmed repair', report.uncertainId));
  } else if (outcome !== undefined) {
    fields.push(detailItems.text('Repair', outcome.status), detailItems.copyId('Repair ID', outcome.operationId));
    if (outcome.status === 'committed') {
      fields.push(identifier('Repaired generation', outcome.committedGeneration));
    }
  }

  if (Option.isSome(diagnostics.releaseStartedAt)) {
    fields.push(timestamp('Release started', diagnostics.releaseStartedAt));
    fields.push(
      Option.isSome(diagnostics.releasedAt)
        ? timestamp('Released', diagnostics.releasedAt)
        : timestamp('Next release check', diagnostics.nextCheckAt),
    );
  }

  return fields;
}

function summary(sessionId: string, report: Report): ReadonlyArray<DetailItem> {
  const { computer } = report;
  const fields = [detailItems.copyId('Session', sessionId)];

  if (computer.status === 'external') {
    return [...fields, detailItems.text('Status', 'Check with the external worker operator.')];
  }

  if (Option.isSome(computer.queue)) {
    fields.push(detailItems.text('Queue', queueMessages[computer.queue.value]));
  }

  if (Option.isSome(computer.allocation)) {
    fields.push(detailItems.text('Allocation', label(computer.allocation)));
    fields.push(detailItems.text('Allocation generation', Option.getOrNull(computer.generation) ?? 'Not recorded'));
  }

  if (Option.isSome(computer.diagnostics)) {
    fields.push(...ownerSummary(computer.diagnostics.value, report));
  }

  if (Option.isSome(computer.allocation) && computer.status !== 'unavailable') {
    fields.push(
      detailItems.text('Maintenance', label(computer.phase)),
      detailItems.text('Last stop phase', label(computer.stopPhase)),
      detailItems.text('Workspace save', computer.isCheckpointing ? 'In progress' : 'Idle'),
      detailItems.text('Automatic save error', computer.hasSaveFailure ? 'Recorded' : 'None recorded'),
      detailItems.text('Last startup phase', label(computer.startupPhase)),
      detailItems.text(
        'Last startup failure',
        Option.isSome(computer.lastStartupFailure)
          ? startupFailures[computer.lastStartupFailure.value]
          : 'None recorded',
      ),
    );
  }

  return fields;
}

function stopAge(inspection: Inspection): string {
  if (Option.isNone(inspection.stopRequestedAt)) {
    return 'Unknown';
  }

  const age = DateTime.toEpochMillis(inspection.observedAt) - DateTime.toEpochMillis(inspection.stopRequestedAt.value);

  return age < 0 ? 'Unknown' : Duration.format(Duration.millis(age));
}

function saveFields(inspection: Inspection): ReadonlyArray<DetailItem> {
  const purpose = Option.getOrNull(inspection.checkpointPurpose);
  const cause = Option.getOrNull(inspection.failureClass);
  const bytes = reachedArchiveLimit(inspection) ? 'Bytes (lower bound)' : 'Bytes';
  const unavailable = { fallback: 'Not recorded' };

  return [
    detailItems.text('Failure', cause === null ? 'Not recorded' : failures[cause]),
    detailItems.text('Save purpose', purpose === 'InstalledTool' ? 'Installed tool' : purpose, unavailable),
    detailItems.text('Failure stage', label(inspection.failurePhase)),
    identifier('Failed generation', inspection.failedGeneration),
    identifier('Failed operation', inspection.failedOperationId),
    identifier('Committed generation', inspection.committedGeneration),
    timestamp('Last capture', inspection.capturedAt),
    identifier('Baseline generation', inspection.baselineGeneration),
    detailItems.text('Loss recovery', inspection.isLossRecoveryQualified ? 'Qualified' : 'Unverified'),
    detailItems.text('Transfer retries', Option.getOrNull(inspection.failureRetries), unavailable),
    detailItems.text('Transfer part', Option.getOrNull(inspection.failurePart), unavailable),
    detailItems.text(bytes, Option.getOrNull(inspection.failureBytes), unavailable),
    detailItems.duration('Step duration', Option.getOrNull(inspection.failureElapsedMs), unavailable),
    detailItems.text('Stop action', label(inspection.stopAction)),
    identifier('Stop operation', inspection.stopOperationId),
    detailItems.text('Stop origin', label(inspection.stopOrigin)),
    timestamp('Stop requested', inspection.stopRequestedAt),
    detailItems.text('Time since request', stopAge(inspection)),
    timestamp('Stop updated', inspection.stopUpdatedAt),
  ];
}

function identityFields(inspection: Inspection): ReadonlyArray<DetailItem> {
  return [
    detailItems.text('Guest provider', inspection.provider),
    detailItems.text('Observed allocation generation', inspection.generation),
    identifier('Machine', inspection.machineId),
    identifier('Machine object', inspection.machineObjectId),
    identifier('Configured application', inspection.configuredApplicationName),
    identifier('Configured machine namespace', inspection.configuredMachineNamespaceId),
    identifier('Configured sandbox namespace', inspection.configuredSandboxNamespaceId),
  ];
}

function computerBody(sessionId: string, report: Report | undefined): PageBody<Report> {
  const surface = detailsSurface<Report>({ fields: (value) => summary(sessionId, value) });
  const overview = { kind: 'single', surface } as const;
  const diagnostics = report === undefined ? undefined : Option.getOrUndefined(report.computer.diagnostics);

  if (diagnostics === undefined) {
    return overview;
  }

  const inspection = Option.getOrUndefined(diagnostics.inspection);
  const files =
    inspection === undefined
      ? []
      : ([
          {
            id: 'files',
            label: 'Files and stop',
            body: { kind: 'single', surface: detailsSurface({ fields: saveFields(inspection) }) },
          },
          {
            id: 'identity',
            label: 'Identity',
            body: { kind: 'single', surface: detailsSurface({ fields: identityFields(inspection) }) },
          },
        ] as const);

  return {
    kind: 'tabs',
    label: 'Computer details',
    tabs: [
      { id: 'overview', label: 'Overview', body: overview },
      { id: 'calls', label: 'Thread calls', body: { kind: 'single', surface: threadCalls(diagnostics.calls) } },
      ...files,
    ],
  };
}

type Props = {
  readonly sessionId: string;
  readonly readerId: string;
  readonly read: PageRead<Report>;
  readonly back: RecordBack;
  readonly actions: PageActions;
};

export function SessionComputerRecord({ sessionId, readerId, read, back, actions }: Props): ReactNode {
  const [selection, onSelect] = useState('overview');
  const body = computerBody(sessionId, read.data);
  const selectedId = body.kind === 'tabs' && body.tabs.some((tab) => tab.id === selection) ? selection : 'overview';
  const isCallTable = selectedId === 'calls';

  return (
    <RecordPage
      title="Session computer"
      back={back}
      actions={isCallTable ? [] : actions}
      scrollRestorationId={readerId}
      read={read}
      retryLabel={read.data === undefined ? 'Try again' : 'Retry refresh'}
      status={isCallTable ? undefined : status}
      alert={isCallTable ? undefined : nextStep}
      body={body.kind === 'tabs' ? { kind: body.kind, label: body.label, tabs: body.tabs, selectedId, onSelect } : body}
    />
  );
}
