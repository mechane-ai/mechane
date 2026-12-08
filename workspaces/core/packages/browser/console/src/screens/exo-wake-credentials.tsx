import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { FormStatus } from '@mechane-ai/elements/forms';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import { ManagedSessionId } from '@mechane/records';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';

type Props = { readonly data: ConsoleData; readonly sessionId: string; readonly isLive: boolean };
type Grants = Awaited<ReturnType<ConsoleData['routines']['listWakeCredentials']>>['items'];

export function ExoWakeCredentials({ data, sessionId, isLive }: Props): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const [grants, setGrants] = useState<Grants>();
  const [credential, setCredential] = useState<string>();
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
          setCredential(undefined);
          setGrants(undefined);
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
          {credential !== undefined && (
            <Details items={[{ label: 'Copy this credential to exo. It is shown once.', value: credential }]} />
          )}
          {grants?.length === 0 && <Muted>No active wake credentials.</Muted>}
          {grants?.map((grant) => (
            <Row key={grant.grantId}>
              <Details items={[{ label: grant.grantId, value: <ConsoleTimestamp value={grant.expiresAt} /> }]} />
              <Button
                tone="danger"
                disabled={isPending}
                onClick={() =>
                  command.run(
                    'revoke',
                    () => data.routines.revokeWakeCredential(target, grant.grantId),
                    () => {
                      setCredential(undefined);
                      load();
                    },
                  )
                }
              >
                Revoke
              </Button>
            </Row>
          ))}
          <Row>
            <Dialog.Close render={<Button disabled={isPending} />}>Close</Dialog.Close>
            <Button
              variant="solid"
              disabled={isPending || !isLive}
              onClick={() =>
                command.run(
                  'issue',
                  () => data.routines.issueWakeCredential(target),
                  (value) => {
                    setCredential(value.credential);
                    load();
                  },
                )
              }
            >
              Issue a wake credential
            </Button>
          </Row>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}
