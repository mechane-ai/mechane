import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { Field, FormStatus, SelectControl } from '@mechane-ai/elements/forms';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import { EXO_WAKE_LONG_GRANT_DAYS, EXO_WAKE_SHORT_GRANT_DAYS } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedSessionId } from '@mechane/records';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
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
  const [grants, setGrants] = useState<Grants>();
  const [issued, setIssued] = useState<IssuedGrant>();
  const [grantDays, setGrantDays] = useState<ExoWakeGrantDays>(EXO_WAKE_SHORT_GRANT_DAYS);
  const command = useManagedCommand();
  const target = ManagedSessionId.make(sessionId);
  const isPending = command.pending !== undefined;

  function load(): void {
    command.run(
      'load',
      () => data.routines.listWakeCredentials(target),
      (result) => setGrants(result.items),
    );
  }

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (isPending) {
          return;
        }

        setOpen(next);

        if (next) {
          load();
        } else {
          setIssued(undefined);
          setGrants(undefined);
          setGrantDays(EXO_WAKE_SHORT_GRANT_DAYS);
        }
      }}
    >
      <Dialog.Trigger render={<Button variant="ghost" />}>exo Work access</Dialog.Trigger>
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>exo Work access</Dialog.Title>
        <Dialog.Description>Authorize exo to wake this session when scheduled work is ready.</Dialog.Description>
        <Stack>
          <Details
            items={[
              { label: 'Workspace ID', value: data.workspace.id },
              { label: 'Session ID', value: sessionId },
            ]}
          />
          {command.error !== undefined && <FormStatus status="error" message={command.error} />}
          {issued !== undefined && (
            <Details
              items={[
                { label: 'Copy this credential to exo. It is shown once.', value: issued.credential },
                { label: 'Grant duration', value: `${issued.grantDays} days` },
                { label: 'Expires', value: <ConsoleTimestamp value={issued.expiresAt} /> },
              ]}
            />
          )}
          {grants?.length === 0 && <Muted>No active wake credentials.</Muted>}
          {grants?.map((grant) => (
            <WakeGrantRow
              key={grant.grantId}
              grant={grant}
              isPending={isPending}
              onRevoke={() =>
                command.run(
                  'revoke',
                  () => data.routines.revokeWakeCredential(target, grant.grantId),
                  () => {
                    setIssued(undefined);
                    load();
                  },
                )
              }
            />
          ))}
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
              disabled={isPending || !isLive}
              onClick={() =>
                command.run(
                  'issue',
                  () => data.routines.issueWakeCredential(target, grantDays),
                  (value) => {
                    setIssued(value);
                    load();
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
      <Details items={[{ label: grant.grantId, value: <ConsoleTimestamp value={grant.expiresAt} /> }]} />
      <Button tone="danger" disabled={isPending} onClick={onRevoke}>
        Revoke
      </Button>
    </Row>
  );
}
