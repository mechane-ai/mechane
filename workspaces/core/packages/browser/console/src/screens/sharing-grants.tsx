import { Button, Muted, Row, Stack, Subheading } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import { FormStatus, SettingsSection } from '@mechane-ai/elements/forms';
import { AlertDialog } from '@mechane-ai/elements/overlays';
import { UnsafeSkeleton } from '@mechane-ai/elements/unsafe';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useSharingGrants } from '../reads.ts';
import { ResourceView } from '../resource.tsx';

export function SharingGrants({ data }: { readonly data: ConsoleData }): ReactNode {
  const grants = useSharingGrants(data);

  return (
    <SettingsSection title="Shared automations">
      <ResourceView
        state={grants}
        label="Loading access grants"
        placeholder={<UnsafeSkeleton reason="Reserves sharing grants list height while grants load" width={150} />}
      >
        {(result, notice) => (
          <Stack>
            {notice}
            {result.items.length === 0 && <Muted>No active sharing grants.</Muted>}
            {result.items.map((grant) => (
              <Stack isCompact key={grant.grantId}>
                <Subheading>{grant.agentId}</Subheading>
                <Details
                  items={[
                    { label: 'exo workspace', value: grant.exoWorkspaceId },
                    { label: 'Routines', value: grant.routineIds.length === 0 ? 'None' : grant.routineIds.join(', ') },
                    {
                      label: 'Deployments',
                      value: grant.deploymentIds.length === 0 ? 'None' : grant.deploymentIds.join(', '),
                    },
                    { label: 'Expires', value: <ConsoleTimestamp value={grant.expiresAt} /> },
                  ]}
                />
                <RevokeSharing revoke={() => data.sharing.revoke(grant.grantId)} agentId={grant.agentId} />
              </Stack>
            ))}
          </Stack>
        )}
      </ResourceView>
    </SettingsSection>
  );
}

function RevokeSharing({
  revoke,
  agentId,
}: {
  readonly revoke: () => Promise<unknown>;
  readonly agentId: string;
}): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;

  return (
    <AlertDialog.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (!isPending) {
          setOpen(next);
        }
      }}
    >
      <AlertDialog.Trigger render={<Button tone="danger" />}>Revoke access</AlertDialog.Trigger>
      <AlertDialog.Backdrop />
      <AlertDialog.Popup>
        <AlertDialog.Title>Revoke access to {agentId}?</AlertDialog.Title>
        <AlertDialog.Description>
          exo will lose read access through this grant. Your automations keep their schedules.
        </AlertDialog.Description>
        {command.error !== undefined && <FormStatus status="error" message={command.error} />}
        <Row>
          <AlertDialog.Close render={<Button disabled={isPending} />}>Cancel</AlertDialog.Close>
          <Button
            tone="danger"
            variant="solid"
            isPending={isPending}
            pendingLabel="Revoking…"
            onClick={() =>
              command.run('revoke', revoke, () => {
                setOpen(false);
                toast.success({ title: 'Access revoked' });
              })
            }
          >
            Revoke access
          </Button>
        </Row>
      </AlertDialog.Popup>
    </AlertDialog.Root>
  );
}
