import { Button, Row, Stack, Status, Subheading, TextLink } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { EmptyState } from '@mechane-ai/elements/feedback';
import { AlertDialog } from '@mechane-ai/elements/overlays';
import { UnsafeSkeleton, UnsafeSkeletonText } from '@mechane-ai/elements/unsafe';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ManagedTimestamp } from './timestamp.tsx';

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

type DeploymentListProps = {
  readonly deployments: ReadonlyArray<DeploymentItem>;
  readonly pending: string | undefined;
  readonly selectedRunsDeploymentId: string | undefined;
  readonly renderRuns: (deployment: DeploymentItem) => ReactNode;
  readonly agentHref?: ((agentId: string) => string) | undefined;
  readonly agentName?: ((agentId: string) => string | undefined) | undefined;
  readonly onRun: (deployment: DeploymentItem) => void;
  readonly onEdit: (deployment: DeploymentItem) => void;
  readonly onTogglePause: (deployment: DeploymentItem) => void;
  readonly onArchive: (deployment: DeploymentItem, close: () => void) => void;
  readonly onToggleRuns: (deployment: DeploymentItem) => void;
};

type DeploymentRunListProps = {
  readonly runs: ReadonlyArray<DeploymentRunItem>;
  readonly sessionHref: (agentId: string, sessionId: string) => string;
};

type DetailEntry = { readonly label: string; readonly value: ReactNode };

function formatBudgetCents(budgetCents: string): string {
  const numericCents = Number(budgetCents);

  if (!Number.isFinite(numericCents)) {
    return `${budgetCents}¢`;
  }

  return `$${(numericCents / CENTS_PER_DOLLAR).toFixed(CURRENCY_DECIMALS)}`;
}

function DeploymentStatus({ deployment }: { readonly deployment: DeploymentItem }): ReactNode {
  if (deployment.archivedAt !== null) {
    return <Status tone="neutral">Archived</Status>;
  }

  if (deployment.pausedReason?.type === 'error') {
    return <Status tone="negative">Paused (error)</Status>;
  }

  if (deployment.status === 'paused') {
    return <Status tone="neutral">Paused</Status>;
  }

  return <Status tone="positive">Active</Status>;
}

function renderAgentValue(
  deployment: DeploymentItem,
  agentHref: ((agentId: string) => string) | undefined,
  agentName: ((agentId: string) => string | undefined) | undefined,
): ReactNode {
  const resolvedName = agentName?.(deployment.agentId) ?? deployment.agentId;

  if (agentHref !== undefined) {
    return (
      <>
        <TextLink href={agentHref(deployment.agentId)}>{resolvedName}</TextLink>
        {` (v${deployment.agentVersion})`}
      </>
    );
  }

  return `${resolvedName} · v${deployment.agentVersion}`;
}

function buildDeploymentDetails(
  deployment: DeploymentItem,
  agentHref: ((agentId: string) => string) | undefined,
  agentName: ((agentId: string) => string | undefined) | undefined,
): ReadonlyArray<DetailEntry> {
  const items: Array<DetailEntry> = [];

  if (deployment.description !== null && deployment.description.length > 0) {
    items.push({ label: 'Description', value: deployment.description });
  }

  if (deployment.pausedReason?.type === 'error') {
    items.push({
      label: 'Paused reason',
      value: (
        <Status tone="negative">
          Auto-paused after scheduled run error ({deployment.pausedReason.errorType}). Unpause once resolved.
        </Status>
      ),
    });
  }

  items.push({ label: 'Agent', value: renderAgentValue(deployment, agentHref, agentName) });

  const schedule = deployment.schedule;

  items.push({
    label: 'Schedule',
    value: schedule === null ? 'Manual only' : `${schedule.expression} · ${schedule.timezone}`,
  });

  const nextRunAt = schedule?.upcomingRunsAt[0];

  items.push({
    label: 'Next run',
    value: nextRunAt === undefined ? 'Not scheduled' : <ManagedTimestamp value={nextRunAt} />,
  });

  if (schedule !== null && schedule.upcomingRunsAt.length > FOLLOWING_RUN_START_INDEX) {
    const followingRuns = schedule.upcomingRunsAt.slice(
      FOLLOWING_RUN_START_INDEX,
      FOLLOWING_RUN_START_INDEX + MAX_FOLLOWING_UPCOMING_RUNS,
    );

    items.push({
      label: 'Upcoming runs',
      value: (
        <Row>
          {followingRuns.map((timestamp) => (
            <ManagedTimestamp key={timestamp} value={timestamp} />
          ))}
        </Row>
      ),
    });
  }

  items.push({
    label: 'Last scheduled run',
    value:
      schedule !== null && schedule.lastRunAt !== null ? (
        <ManagedTimestamp value={schedule.lastRunAt} />
      ) : (
        'None recorded'
      ),
  });

  if (deployment.budgetCents !== null) {
    items.push({ label: 'Spend limit', value: formatBudgetCents(deployment.budgetCents) });
  }

  return items;
}

function buildRunDetails(
  run: DeploymentRunItem,
  sessionHref: (agentId: string, sessionId: string) => string,
): ReadonlyArray<DetailEntry> {
  const items: Array<DetailEntry> = [];

  if (run.sessionId !== null) {
    items.push({
      label: 'Session',
      value: <TextLink href={sessionHref(run.agentId, run.sessionId)}>{`Open session (${run.sessionId})`}</TextLink>,
    });
  }

  if (run.scheduledAt !== null) {
    items.push({ label: 'Scheduled for', value: <ManagedTimestamp value={run.scheduledAt} /> });
  }

  items.push({ label: 'Agent version', value: `v${run.agentVersion}` });

  if (run.errorMessage !== null) {
    items.push({ label: 'Error', value: run.errorMessage });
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
    <AlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!isPending) {
          setOpen(open);
        }
      }}
    >
      <AlertDialog.Trigger
        render={
          <Button
            aria-label={`Archive ${deployment.name}`}
            disabled={isDisabled}
            isPending={isPending}
            pendingLabel="Archiving…"
          />
        }
      >
        Archive
      </AlertDialog.Trigger>
      <AlertDialog.Backdrop />
      <AlertDialog.Popup>
        <AlertDialog.Title>Archive {deployment.name}?</AlertDialog.Title>
        <AlertDialog.Description>
          This deployment will be archived and stop running on its schedule. Its run history stays available.
        </AlertDialog.Description>
        <Row>
          <AlertDialog.Close render={<Button disabled={isPending} />}>Cancel</AlertDialog.Close>
          <Button
            tone="danger"
            data-agent-confirm={`Archive deployment ${deployment.name}?`}
            variant="solid"
            disabled={isPending}
            isPending={isPending}
            pendingLabel="Archiving…"
            onClick={() => onArchive(deployment, () => setOpen(false))}
          >
            Archive deployment
          </Button>
        </Row>
      </AlertDialog.Popup>
    </AlertDialog.Root>
  );
}

const deploymentPlaceholderReason = 'Reserves deployment card heading and metadata height during cold load';
const runsPlaceholderReason = 'Reserves deployment run entry height while run history loads';

export function DeploymentListPlaceholder(): ReactNode {
  return (
    <Stack>
      <Stack isCompact>
        <UnsafeSkeleton reason={deploymentPlaceholderReason} width={200} height={18} />
        <UnsafeSkeletonText reason={deploymentPlaceholderReason} lines={3} />
      </Stack>
      <Stack isCompact>
        <UnsafeSkeleton reason={deploymentPlaceholderReason} width={160} height={18} />
        <UnsafeSkeletonText reason={deploymentPlaceholderReason} lines={3} />
      </Stack>
    </Stack>
  );
}

export function DeploymentRunsPlaceholder(): ReactNode {
  return (
    <Stack isCompact>
      <UnsafeSkeleton reason={runsPlaceholderReason} width={180} height={16} />
      <UnsafeSkeletonText reason={runsPlaceholderReason} lines={2} />
    </Stack>
  );
}

export function DeploymentList({
  deployments,
  pending,
  selectedRunsDeploymentId,
  renderRuns,
  agentHref,
  agentName,
  onRun,
  onEdit,
  onTogglePause,
  onArchive,
  onToggleRuns,
}: DeploymentListProps): ReactNode {
  if (deployments.length === 0) {
    return <EmptyState title="No deployments">Start a new agent session on a cron schedule or on demand.</EmptyState>;
  }

  return (
    <Stack>
      {deployments.map((deployment) => {
        const isArchived = deployment.archivedAt !== null;
        const isPaused = deployment.status === 'paused';
        const isShowingRuns = selectedRunsDeploymentId === deployment.id;

        return (
          <Stack key={deployment.id} isCompact>
            <Row>
              <Subheading>{deployment.name}</Subheading>
              <DeploymentStatus deployment={deployment} />
            </Row>
            <Details items={buildDeploymentDetails(deployment, agentHref, agentName)} />
            <Row>
              {!isArchived && (
                <>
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
                </>
              )}
              <Button
                aria-label={`${isShowingRuns ? 'Hide runs for' : 'Show run history for'} ${deployment.name}`}
                onClick={() => onToggleRuns(deployment)}
              >
                {isShowingRuns ? 'Hide runs' : 'Run history'}
              </Button>
            </Row>
            {isShowingRuns && renderRuns(deployment)}
          </Stack>
        );
      })}
    </Stack>
  );
}

export function DeploymentRunList({ runs, sessionHref }: DeploymentRunListProps): ReactNode {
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
          <Details items={buildRunDetails(run, sessionHref)} />
        </Stack>
      ))}
    </Stack>
  );
}
