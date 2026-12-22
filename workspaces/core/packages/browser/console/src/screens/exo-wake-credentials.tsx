import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { detailItems, Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { Field, FormStatus, Input, SelectControl } from '@mechane-ai/elements/forms';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { ConsoleData } from '@mechane/console-data';
import { grantExpiryOptions } from '@mechane/console-views';
import { EXO_WAKE_LONG_GRANT_DAYS, EXO_WAKE_SHORT_GRANT_DAYS, ExoPairPurpose } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedSessionId } from '@mechane/records';
import { DateTime } from 'effect';
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { ResourceView } from '../resource.tsx';
import { useWakeAccessRead } from './wake-access-read.ts';
import { WakeReviewClients } from './wake-review-clients.tsx';

const durationOptions = [
  { value: String(EXO_WAKE_SHORT_GRANT_DAYS), label: '90 days' },
  { value: String(EXO_WAKE_LONG_GRANT_DAYS), label: '3 years (1,095 days)' },
];

type Props = { readonly data: ConsoleData; readonly sessionId: string; readonly isLive: boolean };
type Grants = Awaited<ReturnType<ConsoleData['routines']['listWakeCredentials']>>['items'];
type IssuedGrant = Awaited<ReturnType<ConsoleData['routines']['issueWakeCredential']>>;

export function ExoWakeCredentials({ data, sessionId, isLive }: Props): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const [issued, setIssued] = useState<IssuedGrant>();
  const [grantDays, setGrantDays] = useState<ExoWakeGrantDays>(EXO_WAKE_SHORT_GRANT_DAYS);
  const command = useManagedCommand();
  const target = ManagedSessionId.make(sessionId);
  const isPending = command.pending !== undefined;
  const load = useCallback((signal: AbortSignal) => data.routines.listWakeCredentials(target, signal), [data, target]);
  const { state, invalidate } = useWakeAccessRead(isOpen ? load : undefined);

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (isPending) {
          return;
        }

        setOpen(next);

        if (!next) {
          setIssued(undefined);
          invalidate();
          setGrantDays(EXO_WAKE_SHORT_GRANT_DAYS);
        }
      }}
    >
      <Dialog.Trigger render={<Button variant="ghost" />}>exo Work access</Dialog.Trigger>
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>exo Work access</Dialog.Title>
        <Dialog.Description>Program access and paid runs each require separate approval.</Dialog.Description>
        <Stack>
          <Details
            items={[detailItems.copyId('Workspace ID', data.workspace.id), detailItems.copyId('Session ID', sessionId)]}
          />
          {command.error !== undefined && <FormStatus status="error" message={command.error} />}
          {issued !== undefined && (
            <Stack isCompact>
              <Field.Root isSensitive>
                <Field.Label>Copy this credential to exo. It is shown once.</Field.Label>
                <Input isSensitive readOnly autoComplete="off" spellCheck={false} value={issued.credential} />
              </Field.Root>
              <Details
                items={[
                  detailItems.text('Grant duration', `${issued.grantDays} days`),
                  detailItems.timestamp('Expires', DateTime.toEpochMillis(issued.expiresAt), grantExpiryOptions),
                ]}
              />
            </Stack>
          )}
          <ResourceView
            state={state}
            label="Loading wake credentials"
            placeholder={<DetailsPlaceholder rows={2} label="Loading wake credentials" />}
          >
            {({ items }) => (
              <>
                {items.length === 0 && <Muted>No active grants.</Muted>}
                {items.map((grant) => (
                  <WakeGrantRow
                    key={grant.grantId}
                    grant={grant}
                    isPending={isPending}
                    onRevoke={() =>
                      command.run(
                        'revoke',
                        () => data.routines.revokeWakeCredential(target, grant.grantId),
                        () => {
                          if (issued?.grantId === grant.grantId) {
                            setIssued(undefined);
                          }

                          invalidate();
                        },
                      )
                    }
                  />
                ))}
              </>
            )}
          </ResourceView>
          <Field.Root name="grantDays" disabled={isPending || !isLive}>
            <Field.Label>Grant duration</Field.Label>
            <SelectControl
              label="Grant duration"
              placeholder="Choose a duration"
              items={durationOptions}
              value={String(grantDays)}
              onValueChange={(value) => {
                if (value === String(EXO_WAKE_LONG_GRANT_DAYS)) {
                  setGrantDays(EXO_WAKE_LONG_GRANT_DAYS);

                  return;
                }

                setGrantDays(EXO_WAKE_SHORT_GRANT_DAYS);
              }}
              disabled={isPending || !isLive}
              required
            />
          </Field.Root>
          {isOpen && <WakeReviewClients data={data} sessionId={target} />}
          <Row>
            <Dialog.Close render={<Button disabled={isPending} />}>Close</Dialog.Close>
            <Button
              variant="solid"
              disabled={isPending || !isLive || state.kind === 'pending'}
              isPending={command.pending === 'issue'}
              pendingLabel="Issuing…"
              onClick={() =>
                command.run(
                  'issue',
                  () => data.routines.issueWakeCredential(target, grantDays),
                  (value) => {
                    setIssued(value);
                    invalidate();
                  },
                )
              }
            >
              Issue a {grantDays}-day credential
            </Button>
          </Row>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}

function accessDetails(grant: Grants[number]) {
  if (grant.purpose === ExoPairPurpose.Program) {
    return detailItems.text('Program only', grant.program ?? 'Unavailable');
  }

  if (grant.purpose === ExoPairPurpose.Sealed) {
    return detailItems.text('Paid sealed runs only', grant.hasSealedRuns ? 'Allowed' : 'Blocked');
  }

  return detailItems.text('Paid sealed runs', grant.hasSealedRuns ? 'Allowed' : 'Blocked');
}

function WakeGrantRow({
  grant,
  isPending,
  onRevoke,
}: {
  readonly grant: Grants[number];
  readonly isPending: boolean;
  readonly onRevoke: () => void;
}): ReactNode {
  return (
    <Row>
      <Details
        items={[
          detailItems.copyId('Grant ID', grant.grantId),
          accessDetails(grant),
          detailItems.timestamp('Expires', DateTime.toEpochMillis(grant.expiresAt), grantExpiryOptions),
        ]}
      />
      <Button tone="danger" disabled={isPending} onClick={onRevoke}>
        Revoke
      </Button>
    </Row>
  );
}
