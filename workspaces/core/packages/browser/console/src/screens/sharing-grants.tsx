import { Button, Muted, Stack, Subheading } from '@mechane-ai/elements';
import { Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import { SettingsSection } from '@mechane-ai/elements/forms';
import { ConfirmDialog } from '@mechane-ai/elements/overlays';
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
        placeholder={<DetailsPlaceholder rows={4} label="Loading access grants" />}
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
    <>
      <Button tone="danger" onClick={() => setOpen(true)}>
        Revoke access
      </Button>
      <ConfirmDialog
        isOpen={isOpen}
        onOpenChange={setOpen}
        title={`Revoke access to ${agentId}?`}
        description="exo will lose read access through this grant. Your automations keep their schedules."
        confirmLabel="Revoke access"
        tone="danger"
        isPending={isPending}
        error={command.error}
        onConfirm={() =>
          command.run('revoke', revoke, () => {
            setOpen(false);
            toast.success({ title: 'Access revoked' });
          })
        }
      />
    </>
  );
}
