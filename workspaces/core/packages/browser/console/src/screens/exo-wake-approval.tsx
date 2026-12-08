import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { Skeleton } from '@mechane-ai/elements/feedback';
import { FormStatus } from '@mechane-ai/elements/forms';
import { ReadingColumn } from '@mechane-ai/elements/layout';
import { UnsafePageSection } from '@mechane-ai/elements/unsafe';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId } from '@mechane/records';
import type { RoutineId } from '@mechane/records';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useExoWakeRequest } from '../reads.ts';
import { ResourceView } from '../resource.tsx';

type ApprovalProps = {
  readonly data: ConsoleData;
  readonly session: ManagedSession;
  readonly agentId: string;
  readonly requestId: RoutineId;
  readonly close: () => void;
};

export function ExoWakeApproval({ data, session, agentId, requestId, close }: ApprovalProps): ReactNode {
  const sessionId = ManagedSessionId.make(session.id);
  const target = useMemo(() => ({ sessionId, requestId }), [sessionId, requestId]);
  const selectedAgentId = ManagedAgentId.make(agentId);

  const request = useMemo(
    () => data.reads.exoWakeRequest({ ...target, agentId: selectedAgentId }),
    [data, target, selectedAgentId],
  );

  const read = useExoWakeRequest(data, request);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const isLive = session.archivedAt === null && session.status !== 'terminated';
  const isVerified = read.kind === 'ready' && read.refresh.kind === 'idle';
  const isRefreshing = read.kind === 'ready' && read.refresh.kind === 'pending';
  const canApprove = isLive && isVerified;
  const canRefresh = !isPending && !isRefreshing;

  async function reload(): Promise<void> {
    await data.refresh(request);
  }

  function approve(grantDays: ExoWakeGrantDays): void {
    command.run('approve', async () => {
      try {
        return await data.routines.approveWakeRequest({ ...target, grantDays });
      } finally {
        await Promise.allSettled([reload()]);
      }
    });
  }

  return (
    <UnsafePageSection
      reason="Inline wake approval section rendered above the session workbench"
      title="Approve exo Work access"
    >
      <ReadingColumn>
        <Stack>
          <ResourceView state={read} label="Verifying wake request" placeholder={<Skeleton width={196} />}>
            {(wake) => (
              <Stack>
                <Muted>
                  Compare this request ID with the one in the CLI. Approval lets exo wake this exact session. Manage or
                  revoke the grant from exo Work access on this session.
                </Muted>
                <Details
                  items={[
                    { label: 'Workspace', value: data.workspace.name },
                    { label: 'Workspace ID', value: data.workspace.id },
                    { label: 'Agent', value: session.agentName },
                    { label: 'Session ID', value: sessionId },
                    { label: 'Request ID', value: requestId },
                    { label: 'Grant duration', value: `${wake.grantDays} days` },
                    { label: 'Approve before', value: <ConsoleTimestamp value={wake.expiresAt} /> },
                  ]}
                />
                {wake.status === 'approved' && (
                  <output>Wake access approved. Return to the CLI to finish configuring the work item.</output>
                )}
                {wake.status === 'denied' && (
                  <output>The owner denied this wake request. Start a new request from the CLI.</output>
                )}
                {wake.status === 'expired' && <Muted>This request expired. Start a new request from the CLI.</Muted>}
                {wake.status === 'pending' && !isLive && (
                  <FormStatus status="error" message="Choose an active session in the CLI to approve wake access." />
                )}
                {command.error !== undefined && <FormStatus status="error" message={command.error} />}
                {wake.status === 'pending' && (
                  <Row>
                    <Button
                      onClick={() => approve(wake.grantDays)}
                      variant="solid"
                      disabled={!canApprove}
                      isPending={isPending}
                      pendingLabel="Approving…"
                    >
                      Approve wake access
                    </Button>
                    <Button onClick={() => Promise.allSettled([reload()])} disabled={!canRefresh}>
                      Refresh request
                    </Button>
                  </Row>
                )}
              </Stack>
            )}
          </ResourceView>
          <div>
            <Button disabled={isPending} onClick={close}>
              Close request
            </Button>
          </div>
        </Stack>
      </ReadingColumn>
    </UnsafePageSection>
  );
}
