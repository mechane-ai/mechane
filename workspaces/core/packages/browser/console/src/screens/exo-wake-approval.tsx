import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { detailItems, Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { FormStatus, SettingsSection } from '@mechane-ai/elements/forms';
import { ReadingColumn } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import { consoleTimestampOptions } from '@mechane/console-views';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId } from '@mechane/records';
import type { RoutineId } from '@mechane/records';
import { DateTime } from 'effect';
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
  const canApprove = isLive && isVerified;

  async function reload(): Promise<void> {
    await data.refresh(request);
  }

  function approve(grantDays: ExoWakeGrantDays, renewGrantId: RoutineId | undefined): void {
    command.run('approve', async () => {
      try {
        if (renewGrantId !== undefined) {
          return await data.routines.approveWakeRequest({ ...target, grantDays, renewGrantId });
        }

        return await data.routines.approveWakeRequest({ ...target, grantDays });
      } finally {
        await Promise.allSettled([reload()]);
      }
    });
  }

  return (
    <ReadingColumn>
      <SettingsSection title="exo Work access request">
        <Stack>
          <ResourceView
            state={read}
            label="Verifying wake request"
            placeholder={<DetailsPlaceholder rows={7} label="Verifying wake request" />}
          >
            {(wake, notice) => (
              <Stack>
                {notice}
                {wake.status === 'pending' && (
                  <Muted>
                    Compare this request ID with the one in the CLI. Approval lets exo wake this session and start
                    sealed exo runs in this workspace. You can revoke the grant in exo Work access.
                  </Muted>
                )}
                {wake.status === 'pending' && wake.renewGrantId !== undefined && (
                  <Muted>
                    Renew grant {wake.renewGrantId}? Approval immediately invalidates its current credential and
                    preserves pending work.
                  </Muted>
                )}
                <Details
                  items={[
                    detailItems.text('Workspace', data.workspace.name),
                    detailItems.copyId('Workspace ID', data.workspace.id),
                    detailItems.text('Agent', session.agentName),
                    detailItems.copyId('Session ID', sessionId),
                    detailItems.copyId('Request ID', requestId),
                    detailItems.text('Grant duration', `${wake.grantDays.toLocaleString('en-US')} days`),
                    detailItems.timestamp(
                      wake.status === 'pending' ? 'Approve before' : 'Request deadline',
                      DateTime.toEpochMillis(wake.expiresAt),
                      consoleTimestampOptions,
                    ),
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
                      onClick={() => approve(wake.grantDays, wake.renewGrantId)}
                      variant="solid"
                      disabled={!canApprove}
                      isPending={isPending}
                      pendingLabel="Approving…"
                    >
                      Approve wake access
                    </Button>
                  </Row>
                )}
              </Stack>
            )}
          </ResourceView>
          <Row>
            <Button disabled={isPending} onClick={close}>
              Close request
            </Button>
          </Row>
        </Stack>
      </SettingsSection>
    </ReadingColumn>
  );
}
