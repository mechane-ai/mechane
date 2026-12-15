import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { detailItems, Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { Field, FormStatus, Input, SettingsSection } from '@mechane-ai/elements/forms';
import { ReadingColumn } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import { consoleTimestampOptions } from '@mechane/console-views';
import { EXO_WAKE_LONG_GRANT_DAYS, EXO_WAKE_SHORT_GRANT_DAYS, REVIEW_CLIENT_PAIR_DAYS } from '@mechane/protocol';
import { ManagedSessionId } from '@mechane/records';
import type { RoutineId } from '@mechane/records';
import { DateTime } from 'effect';
import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { ResourceView } from '../resource.tsx';
import { useWakeAccessRead } from './wake-access-read.ts';

type PairProps = {
  readonly data: ConsoleData;
  readonly session: ManagedSession;
  readonly pairId: RoutineId;
  readonly close: () => void;
};

const expiresLabel = {
  pending: 'Pair before',
  paired: 'Pairing expires',
  expired: 'Pairing expired',
  revoked: 'Pairing expiration',
};

export function WakeReviewPair({ data, session, pairId, close }: PairProps): ReactNode {
  const sessionId = ManagedSessionId.make(session.id);
  const load = useCallback(
    (signal: AbortSignal) => data.routines.reviewPair({ sessionId, pairId }, signal),
    [data, sessionId, pairId],
  );
  const { state, invalidate } = useWakeAccessRead(load);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const isLive = typeof session.archivedAt !== 'string' && session.status !== 'terminated';

  function approve(): void {
    if (!isLive || state.kind !== 'ready' || state.value.status !== 'pending') {
      return;
    }

    const { userCode } = state.value;

    if (userCode !== undefined) {
      command.run('approve', () => data.routines.approveReviewPair({ sessionId, pairId, userCode }), invalidate);
    }
  }

  function revoke(): void {
    command.run('revoke', () => data.routines.revokeReviewPair({ sessionId, pairId }), invalidate);
  }

  return (
    <ReadingColumn>
      <SettingsSection title="Pair a chat host for wake reviews">
        <Stack>
          {command.error !== undefined && <FormStatus status="error" message={command.error} />}
          <ResourceView
            state={state}
            label="Loading pairing details"
            placeholder={<DetailsPlaceholder rows={5} label="Loading pairing details" />}
          >
            {(pair) => (
              <Stack>
                <Details
                  items={[
                    detailItems.text('Workspace', data.workspace.name),
                    detailItems.text('Agent', session.agentName),
                    detailItems.copyId('Session ID', sessionId),
                    detailItems.copyId('Pairing ID', pairId),
                    detailItems.timestamp(
                      expiresLabel[pair.status],
                      DateTime.toEpochMillis(pair.expiresAt),
                      consoleTimestampOptions,
                    ),
                  ]}
                />
                {pair.status === 'pending' && pair.userCode !== undefined && (
                  <>
                    <Field.Root isSensitive>
                      <Field.Label>Pairing code</Field.Label>
                      <Input isSensitive readOnly autoComplete="off" value={pair.userCode} />
                    </Field.Root>
                    <Muted>
                      Confirm this code matches your CLI. For {REVIEW_CLIENT_PAIR_DAYS.toLocaleString('en-US')} days,
                      this host can review and approve or deny exo wake requests for this session. Each approval gives
                      exo a wake credential for {EXO_WAKE_SHORT_GRANT_DAYS} or{' '}
                      {EXO_WAKE_LONG_GRANT_DAYS.toLocaleString('en-US')} days. Pair a host you trust to relay your
                      choice.
                    </Muted>
                    {!isLive && <FormStatus status="error" message="Choose an active session to pair a chat host." />}
                    <Button
                      onClick={approve}
                      variant="solid"
                      disabled={!isLive || isPending}
                      isPending={command.pending === 'approve'}
                      pendingLabel="Pairing…"
                    >
                      Pair this chat host
                    </Button>
                  </>
                )}
                {pair.status === 'paired' && (
                  <>
                    <output>Chat host paired. Return to the CLI to finish setup.</output>
                    <Button
                      onClick={revoke}
                      disabled={isPending}
                      tone="danger"
                      isPending={command.pending === 'revoke'}
                      pendingLabel="Revoking…"
                    >
                      Revoke this pairing
                    </Button>
                  </>
                )}
                {pair.status === 'expired' && <Muted>This pairing expired. Start a new pairing from the CLI.</Muted>}
                {pair.status === 'revoked' && <output>Chat host pairing revoked.</output>}
              </Stack>
            )}
          </ResourceView>
          <Row>
            <Button onClick={close} disabled={isPending}>
              Close pairing
            </Button>
          </Row>
        </Stack>
      </SettingsSection>
    </ReadingColumn>
  );
}
