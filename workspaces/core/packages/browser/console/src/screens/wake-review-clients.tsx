import { Button, Muted, Row, Stack, Subheading } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { FormStatus } from '@mechane-ai/elements/forms';
import { UnsafeSkeleton } from '@mechane-ai/elements/unsafe';
import { problemMessage } from '@mechane/console-data';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import type { ManagedSessionId, RoutineId } from '@mechane/records';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';

type Pairings = Awaited<ReturnType<ConsoleData['routines']['listReviewPairs']>>['items'];

type ReviewClientsProps = { readonly data: ConsoleData; readonly sessionId: ManagedSessionId };

export function WakeReviewClients({ data, sessionId }: ReviewClientsProps): ReactNode {
  const [pairings, setPairings] = useState<Pairings>();
  const [readError, setReadError] = useState<string>();
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;

  useEffect(() => {
    const controller = new AbortController();

    async function load(): Promise<void> {
      try {
        const result = await data.routines.listReviewPairs(sessionId, controller.signal);

        if (!controller.signal.aborted) {
          setPairings(result.items);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setReadError(problemMessage(cause));
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [data, sessionId]);

  function revoke(pairId: RoutineId): void {
    command.run(
      pairId,
      async () => {
        await data.routines.revokeReviewPair({ sessionId, pairId });

        return await data.routines.listReviewPairs(sessionId);
      },
      ({ items }) => setPairings(items),
    );
  }

  const error = readError ?? command.error;
  const isLoading = pairings === undefined && readError === undefined;

  return (
    <Stack>
      <Subheading>Paired chat hosts</Subheading>
      {error !== undefined && <FormStatus status="error" message={error} />}
      {isLoading && <UnsafeSkeleton reason="Reserves paired chat hosts list height while loading" width={196} />}
      {pairings?.length === 0 && <Muted>No active chat hosts for this session.</Muted>}
      {pairings?.map(({ pairId, expiresAt }) => (
        <Row key={pairId}>
          <Details items={[{ label: pairId, value: <ConsoleTimestamp value={expiresAt} /> }]} />
          <Button
            onClick={() => revoke(pairId)}
            tone="danger"
            disabled={isPending}
            isPending={command.pending === pairId}
            pendingLabel="Revoking…"
          >
            Revoke host
          </Button>
        </Row>
      ))}
    </Stack>
  );
}
