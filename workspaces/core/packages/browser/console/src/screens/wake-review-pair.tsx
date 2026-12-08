import { Button, Muted, Stack } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { FormStatus } from '@mechane-ai/elements/forms';
import { ReadingColumn } from '@mechane-ai/elements/layout';
import { UnsafePageSection, UnsafeSkeleton } from '@mechane-ai/elements/unsafe';
import { problemMessage } from '@mechane/console-data';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import { EXO_WAKE_LONG_GRANT_DAYS, EXO_WAKE_SHORT_GRANT_DAYS, REVIEW_CLIENT_PAIR_DAYS } from '@mechane/protocol';
import { ManagedSessionId } from '@mechane/records';
import type { RoutineId } from '@mechane/records';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';

type PairProps = {
  readonly data: ConsoleData;
  readonly session: ManagedSession;
  readonly pairId: RoutineId;
  readonly close: () => void;
};

type Pair = Awaited<ReturnType<ConsoleData['routines']['reviewPair']>>;

export function WakeReviewPair({ data, session, pairId, close }: PairProps): ReactNode {
  const [pair, setPair] = useState<Pair>();
  const [error, setError] = useState<string>();
  const sessionId = ManagedSessionId.make(session.id);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const isArchived = typeof session.archivedAt === 'string';
  const isLive = !isArchived && session.status !== 'terminated';

  useEffect(() => {
    const controller = new AbortController();

    async function load(): Promise<void> {
      try {
        const result = await data.routines.reviewPair({ sessionId, pairId }, controller.signal);

        if (!controller.signal.aborted) {
          setPair(result);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(problemMessage(cause));
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [data, sessionId, pairId]);

  function approve(): void {
    const userCode = pair?.userCode;

    if (!isLive || pair?.status !== 'pending' || userCode === undefined) {
      return;
    }

    command.run(
      'approve',
      async () => {
        await data.routines.approveReviewPair({ sessionId, pairId, userCode });

        return await data.routines.reviewPair({ sessionId, pairId });
      },
      setPair,
    );
  }

  function revoke(): void {
    command.run(
      'revoke',
      async () => {
        await data.routines.revokeReviewPair({ sessionId, pairId });

        return await data.routines.reviewPair({ sessionId, pairId });
      },
      setPair,
    );
  }

  const errorMessage = error ?? command.error;
  const isLoading = pair === undefined && error === undefined;
  const isReadyToPair = pair?.status === 'pending' && pair.userCode !== undefined;
  const isPairDisabled = !isLive || isPending;

  const expiresLabel = {
    pending: 'Pair before',
    paired: 'Pairing expires',
    expired: 'Pairing expired',
    revoked: 'Pairing expiration',
  };

  return (
    <UnsafePageSection
      reason="Inline chat-host pairing section rendered above the session workbench"
      title="Pair a chat host for wake reviews"
    >
      <ReadingColumn>
        <Stack>
          {errorMessage !== undefined && <FormStatus status="error" message={errorMessage} />}
          {isLoading && <UnsafeSkeleton reason="Reserves pairing detail height while pairing loads" width={196} />}
          {pair !== undefined && (
            <Details
              items={[
                { label: 'Workspace', value: data.workspace.name },
                { label: 'Agent', value: session.agentName },
                { label: 'Session ID', value: sessionId },
                { label: 'Pairing ID', value: pairId },
                { label: expiresLabel[pair.status], value: <ConsoleTimestamp value={pair.expiresAt} /> },
              ]}
            />
          )}
          {isReadyToPair && (
            <>
              <Details items={[{ label: 'Pairing code', value: pair.userCode }]} />
              <Muted>
                Confirm this code matches your CLI. For {REVIEW_CLIENT_PAIR_DAYS} days, this host can review and approve
                or deny exo wake requests for this session. Each approval gives exo a wake credential for{' '}
                {EXO_WAKE_SHORT_GRANT_DAYS} or {EXO_WAKE_LONG_GRANT_DAYS} days. Pair a host you trust to relay your
                choice.
              </Muted>
              {!isLive && <FormStatus status="error" message="Choose an active session to pair a chat host." />}
              <Button
                onClick={approve}
                variant="solid"
                disabled={isPairDisabled}
                isPending={command.pending === 'approve'}
                pendingLabel="Pairing…"
              >
                Pair this chat host
              </Button>
            </>
          )}
          {pair?.status === 'paired' && (
            <>
              <output>Chat host paired. Return to the CLI to finish setup.</output>
              <Button onClick={revoke} disabled={isPending} tone="danger">
                Revoke this pairing
              </Button>
            </>
          )}
          {pair?.status === 'expired' && <Muted>This pairing expired. Start a new pairing from the CLI.</Muted>}
          {pair?.status === 'revoked' && <output>Chat host pairing revoked.</output>}
          <div>
            <Button onClick={close} disabled={isPending}>
              Close pairing
            </Button>
          </div>
        </Stack>
      </ReadingColumn>
    </UnsafePageSection>
  );
}
