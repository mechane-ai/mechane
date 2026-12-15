import { Button, Row, Stack, Status } from '@mechane-ai/elements';
import {
  collectionSurface,
  detailItems,
  Details,
  DetailsPlaceholder,
  tableColumns,
} from '@mechane-ai/elements/collections';
import type { CollectionSurfaceSpec, DetailItem } from '@mechane-ai/elements/collections';
import { EmptyState } from '@mechane-ai/elements/feedback';
import type { ReadState } from '@mechane-ai/elements/feedback';
import type { StatusSpec } from '@mechane-ai/elements/layout';
import { ConfirmDialog, Dialog } from '@mechane-ai/elements/overlays';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { consoleTimestampOptions } from '../record-time.ts';
import { MANAGED_NAME_WIDTH_PX } from './lists.tsx';
import { ManagedTimestamp, managedTime } from './timestamp.tsx';

const CENTS_PER_DOLLAR = 100;
const CURRENCY_DECIMALS = 2;
const FOLLOWING_RUN_START_INDEX = 1;
const MAX_FOLLOWING_UPCOMING_RUNS = 5;

type DeploymentScheduleView = {
  readonly expression: string;
  readonly timezone: string;
  readonly lastRunAt: string | null;
  readonly upcomingRunsAt: ReadonlyArray<string>;
};

type DeploymentPausedReasonView = { readonly type: 'manual' } | { readonly type: 'error'; readonly errorType: string };

export type DeploymentItem = {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly environmentId: string;
  readonly status: 'active' | 'paused';
  readonly pausedReason: DeploymentPausedReasonView | null;
  readonly schedule: DeploymentScheduleView | null;
  readonly budgetCents: string | null;
  readonly initialPrompt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
};

type DeploymentRunItem = {
  readonly id: string;
  readonly deploymentId: string;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly triggerType: 'schedule' | 'manual';
  readonly scheduledAt: string | null;
  readonly sessionId: string | null;
  readonly errorType: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
};

type Destination = { readonly href: string; readonly onNavigate: () => void };

type DeploymentDetailsProps = {
  readonly deployment: DeploymentItem;
  readonly onClose: () => void;
  readonly pending: string | undefined;
  readonly selectedRunsDeploymentId: string | undefined;
  readonly renderRuns: (deployment: DeploymentItem) => ReactNode;
  readonly agentLink?: ((agentId: string) => Destination) | undefined;
  readonly agentName?: ((agentId: string) => string | undefined) | undefined;
  readonly onRun: (deployment: DeploymentItem) => void;
  readonly onEdit: (deployment: DeploymentItem) => void;
  readonly onTogglePause: (deployment: DeploymentItem) => void;
  readonly onArchive: (deployment: DeploymentItem, close: () => void) => void;
  readonly onToggleRuns: (deployment: DeploymentItem) => void;
};

type DeploymentRunListProps = {
  readonly runs: ReadonlyArray<DeploymentRunItem>;
  readonly sessionLink: (agentId: string, sessionId: string) => Destination;
};

function deploymentStatus(deployment: DeploymentItem): StatusSpec {
  if (deployment.archivedAt !== null) {
    return { label: 'Archived', tone: 'neutral' };
  }

  if (deployment.pausedReason?.type === 'error') {
    return { label: 'Paused (error)', tone: 'negative' };
  }

  if (deployment.status === 'paused') {
    return { label: 'Paused', tone: 'neutral' };
  }

  return { label: 'Active', tone: 'positive' };
}

function scheduleLabel({ schedule }: DeploymentItem): string {
  return schedule === null ? 'Manual only' : `${schedule.expression} · ${schedule.timezone}`;
}

export function deploymentSurface({
  agentName,
  onOpen,
  ...paging
}: Pick<CollectionSurfaceSpec<DeploymentItem>, 'pagination' | 'focusRowId'> &
  Pick<DeploymentDetailsProps, 'agentName'> & {
    readonly read: ReadState<ReadonlyArray<DeploymentItem>>;
    readonly onOpen: (deployment: DeploymentItem) => void;
  }) {
  return collectionSurface<DeploymentItem>({
    ...paging,
    caption: 'Deployments',
    getRowId: (deployment) => deployment.id,
    rowAction: { kind: 'local', label: (deployment) => `Open ${deployment.name}`, onAction: onOpen },
    columns: [
      tableColumns.primary({
        id: 'deployment',
        label: 'Deployment',
        width: MANAGED_NAME_WIDTH_PX,
        text: (deployment) => deployment.name,
      }),
      ...(agentName === undefined
        ? []
        : [
            tableColumns.text<DeploymentItem>({
              id: 'agent',
              label: 'Agent',
              text: (deployment) => agentName(deployment.agentId) ?? deployment.agentId,
              isSecondary: true,
            }),
          ]),
      tableColumns.status({
        id: 'status',
        label: 'Status',
        value: (deployment) => deploymentStatus(deployment).label,
        tone: (deployment) => deploymentStatus(deployment).tone,
      }),
      tableColumns.text({
        id: 'schedule',
        label: 'Schedule',
        text: (deployment) => deployment.schedule?.expression ?? 'Manual only',
        secondary: (deployment) => deployment.schedule?.timezone,
        isSecondary: true,
      }),
      tableColumns.timestamp({
        id: 'next',
        label: 'Next run (UTC)',
        isSecondary: true,
        ...consoleTimestampOptions,
        fallback: 'Not scheduled',
        ms: (deployment) => {
          const next = deployment.schedule?.upcomingRunsAt[0];

          return next === undefined ? null : Date.parse(next);
        },
      }),
    ],
    emptyTitle: 'No deployments',
    emptyMessage: 'Start a new agent session on a cron schedule or on demand.',
  });
}

function deploymentDetails(
  deployment: DeploymentItem,
  agentLink: DeploymentDetailsProps['agentLink'],
  agentName: DeploymentDetailsProps['agentName'],
): ReadonlyArray<DetailItem> {
  const status = deploymentStatus(deployment);
  const items = [detailItems.status('Status', status.label, status.tone)];

  if (deployment.description) {
    items.push(detailItems.text('Description', deployment.description));
  }

  if (deployment.pausedReason?.type === 'error') {
    items.push(
      detailItems.text(
        'Paused reason',
        `Scheduled run failed (${deployment.pausedReason.errorType}). Unpause once resolved.`,
      ),
    );
  }

  const name = `${agentName?.(deployment.agentId) ?? deployment.agentId} · v${deployment.agentVersion}`;
  const schedule = deployment.schedule;
  const agent = agentLink?.(deployment.agentId);

  items.push(
    agent === undefined
      ? detailItems.text('Agent', name)
      : detailItems.link('Agent', name, agent.href, agent.onNavigate),
    detailItems.text('Schedule', scheduleLabel(deployment)),
    detailItems.timestamp('Next run', schedule?.upcomingRunsAt[0], { ...managedTime, fallback: 'Not scheduled' }),
  );
  const upcoming =
    schedule?.upcomingRunsAt.slice(
      FOLLOWING_RUN_START_INDEX,
      FOLLOWING_RUN_START_INDEX + MAX_FOLLOWING_UPCOMING_RUNS,
    ) ?? [];

  if (upcoming.length > 0) {
    items.push(
      detailItems.text('Upcoming runs', upcoming.map((time) => managedTime.format(Date.parse(time))).join(' · ')),
    );
  }

  items.push(
    detailItems.timestamp('Last scheduled run', schedule?.lastRunAt, { ...managedTime, fallback: 'None recorded' }),
  );

  if (deployment.budgetCents !== null) {
    items.push(
      detailItems.currency('Spend limit', {
        usd: Number(deployment.budgetCents) / CENTS_PER_DOLLAR,
        decimals: CURRENCY_DECIMALS,
        locale: 'en-US',
      }),
    );
  }

  return items;
}

function buildRunDetails(
  run: DeploymentRunItem,
  sessionLink: DeploymentRunListProps['sessionLink'],
): ReadonlyArray<DetailItem> {
  const items: Array<DetailItem> = [];

  if (run.sessionId !== null) {
    const { href, onNavigate } = sessionLink(run.agentId, run.sessionId);

    items.push(detailItems.link('Session', `Open session (${run.sessionId})`, href, onNavigate));
  }

  if (run.scheduledAt !== null) {
    items.push(detailItems.timestamp('Scheduled for', run.scheduledAt, managedTime));
  }

  items.push(detailItems.text('Agent version', `v${run.agentVersion}`));

  if (run.errorMessage !== null) {
    items.push(detailItems.text('Error', run.errorMessage));
  }

  return items;
}

function ArchiveDeploymentControl({
  deployment,
  isDisabled,
  isPending,
  onArchive,
}: {
  readonly deployment: DeploymentItem;
  readonly isDisabled: boolean;
  readonly isPending: boolean;
  readonly onArchive: (deployment: DeploymentItem, close: () => void) => void;
}): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <Button
        aria-label={`Archive ${deployment.name}`}
        disabled={isDisabled}
        isPending={isPending}
        pendingLabel="Archiving…"
        onClick={() => setOpen(true)}
      >
        Archive
      </Button>
      <ConfirmDialog
        isOpen={isOpen}
        onOpenChange={setOpen}
        title={`Archive ${deployment.name}?`}
        description="This deployment will be archived and stop running on its schedule. Its run history stays available."
        confirmLabel="Archive deployment"
        tone="danger"
        isPending={isPending}
        onConfirm={() => onArchive(deployment, () => setOpen(false))}
      />
    </>
  );
}

export function DeploymentRunsPlaceholder(): ReactNode {
  return <DetailsPlaceholder rows={3} label="Loading deployment runs" />;
}

export function DeploymentDetails({
  deployment,
  onClose,
  pending,
  selectedRunsDeploymentId,
  renderRuns,
  agentLink,
  agentName,
  onRun,
  onEdit,
  onTogglePause,
  onArchive,
  onToggleRuns,
}: DeploymentDetailsProps): ReactNode {
  const isArchived = deployment.archivedAt !== null;
  const isPaused = deployment.status === 'paused';
  const isShowingRuns = selectedRunsDeploymentId === deployment.id;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && pending === undefined) {
          onClose();
        }
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>{deployment.name}</Dialog.Title>
        <Stack>
          <Details items={deploymentDetails(deployment, agentLink, agentName)} />
          {!isArchived && (
            <Row>
              <Button
                aria-label={`Run ${deployment.name} now`}
                disabled={pending !== undefined}
                isPending={pending === `${deployment.id}:run`}
                pendingLabel="Starting run…"
                onClick={() => onRun(deployment)}
              >
                Run now
              </Button>
              <Button
                aria-label={`Edit ${deployment.name}`}
                disabled={pending !== undefined}
                onClick={() => onEdit(deployment)}
              >
                Edit
              </Button>
              <Button
                aria-label={`${isPaused ? 'Unpause' : 'Pause'} ${deployment.name}`}
                disabled={pending !== undefined}
                isPending={pending === `${deployment.id}:pause`}
                pendingLabel={isPaused ? 'Unpausing…' : 'Pausing…'}
                onClick={() => onTogglePause(deployment)}
              >
                {isPaused ? 'Unpause' : 'Pause'}
              </Button>
              <ArchiveDeploymentControl
                deployment={deployment}
                isDisabled={pending !== undefined}
                isPending={pending === `${deployment.id}:archive`}
                onArchive={onArchive}
              />
            </Row>
          )}
          <Button
            aria-label={`${isShowingRuns ? 'Hide runs for' : 'Show run history for'} ${deployment.name}`}
            onClick={() => onToggleRuns(deployment)}
          >
            {isShowingRuns ? 'Hide runs' : 'Run history'}
          </Button>
          {isShowingRuns && renderRuns(deployment)}

          <Dialog.Close render={<Button disabled={pending !== undefined} />}>Close</Dialog.Close>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}

export function DeploymentRunList({ runs, sessionLink }: DeploymentRunListProps): ReactNode {
  if (runs.length === 0) {
    return <EmptyState title="No runs yet">Runs will appear here after scheduled or manual triggers.</EmptyState>;
  }

  return (
    <Stack isCompact>
      {runs.map((run) => (
        <Stack key={run.id} isCompact>
          <Row>
            <Status tone="neutral">{run.triggerType === 'schedule' ? 'Scheduled' : 'Manual'}</Status>
            <Status tone={run.errorType === null ? 'positive' : 'negative'}>
              {run.errorType === null ? 'Started' : run.errorType}
            </Status>
            <ManagedTimestamp value={run.createdAt} />
          </Row>
          <Details items={buildRunDetails(run, sessionLink)} />
        </Stack>
      ))}
    </Stack>
  );
}
