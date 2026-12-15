import { Button, Muted, Row, Stack, Subheading } from '@mechane-ai/elements';
import { detailItems, Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { FormStatus } from '@mechane-ai/elements/forms';
import type { ConsoleData } from '@mechane/console-data';
import { consoleTimestampOptions } from '@mechane/console-views';
import type { ManagedSessionId, RoutineId } from '@mechane/records';
import { DateTime } from 'effect';
import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { ResourceView } from '../resource.tsx';
import { useWakeAccessRead } from './wake-access-read.ts';

type ReviewClientsProps = { readonly data: ConsoleData; readonly sessionId: ManagedSessionId };

export function WakeReviewClients({ data, sessionId }: ReviewClientsProps): ReactNode {
  const load = useCallback(
    (signal: AbortSignal) => data.routines.listReviewPairs(sessionId, signal),
    [data, sessionId],
  );
  const { state, invalidate } = useWakeAccessRead(load);
  const command = useManagedCommand();

  function revoke(pairId: RoutineId): void {
    command.run(pairId, () => data.routines.revokeReviewPair({ sessionId, pairId }), invalidate);
  }

  return (
    <Stack>
      <Subheading>Paired chat hosts</Subheading>
      {command.error !== undefined && <FormStatus status="error" message={command.error} />}
      <ResourceView
        state={state}
        label="Loading paired chat hosts"
        placeholder={<DetailsPlaceholder rows={2} label="Loading paired chat hosts" />}
      >
        {({ items }) => (
          <>
            {items.length === 0 && <Muted>No active chat hosts for this session.</Muted>}
            {items.map(({ pairId, expiresAt }) => (
              <Row key={pairId}>
                <Details
                  items={[
                    detailItems.copyId('Pairing ID', pairId),
                    detailItems.timestamp('Expires', DateTime.toEpochMillis(expiresAt), consoleTimestampOptions),
                  ]}
                />
                <Button
                  onClick={() => revoke(pairId)}
                  tone="danger"
                  disabled={command.pending !== undefined}
                  isPending={command.pending === pairId}
                  pendingLabel="Revoking…"
                >
                  Revoke host
                </Button>
              </Row>
            ))}
          </>
        )}
      </ResourceView>
    </Stack>
  );
}
