import { Muted, MutationButton, Stack, Subheading } from '@mechane-ai/elements';
import { Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { SettingsSection } from '@mechane-ai/elements/forms';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import type { ReactNode } from 'react';
import { useManagedWrite } from '../managed-command.ts';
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

export function RevokeSharing({
  revoke,
  agentId,
}: {
  readonly revoke: () => Promise<unknown>;
  readonly agentId: string;
}): ReactNode {
  const run = useManagedWrite({ run: revoke, success: 'Access revoked' });

  return (
    <MutationButton
      label="Revoke access"
      tone="negative"
      onRun={run}
      confirm={{
        title: `Revoke access to ${agentId}?`,
        description: 'exo will lose read access through this grant. Your automations keep their schedules.',
      }}
    />
  );
}
