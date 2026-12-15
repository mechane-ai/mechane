import { collectionSurface, detailItems, detailsSurface, tableColumns } from '@mechane-ai/elements/collections';
import { mapReadState } from '@mechane-ai/elements/feedback';
import { sectionsSurface } from '@mechane-ai/elements/layout';
import type { ActionConfirmation, WorkspaceTab } from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { consoleTimestampOptions } from '@mechane/console-views';
import { DateTime } from 'effect';
import { useState } from 'react';
import { useManagedWrite } from '../managed-command.ts';
import { useSharingGrants } from '../reads.ts';
import { pageRead } from '../resource.tsx';

type Grants = NonNullable<ReturnType<ConsoleData['sharing']['grants']>>;
type Grant = Grants['items'][number];

const columns = [
  tableColumns.primary<Grant>({ id: 'agent', label: 'Agent', text: (grant) => grant.agentId }),
  tableColumns.identifier<Grant>({
    id: 'workspace',
    label: 'exo workspace',
    value: (grant) => grant.exoWorkspaceId,
    shouldTruncate: true,
  }),
  tableColumns.number<Grant>({
    id: 'routines',
    label: 'Routines',
    locale: 'en-US',
    value: (grant) => grant.routineIds.length,
  }),
  tableColumns.number<Grant>({
    id: 'deployments',
    label: 'Deployments',
    locale: 'en-US',
    value: (grant) => grant.deploymentIds.length,
  }),
  tableColumns.timestamp<Grant>({
    id: 'expires',
    label: 'Expires',
    ms: (grant) => DateTime.toEpochMillis(grant.expiresAt),
    ...consoleTimestampOptions,
  }),
];

export function sharingConfirmation(agentId: string): ActionConfirmation {
  return {
    title: `Revoke access to ${agentId}?`,
    description: 'exo will lose read access through this grant. Your automations keep their schedules.',
    confirmLabel: 'Revoke access',
  };
}

export function useSharingTab(data: ConsoleData, isActive: boolean): WorkspaceTab<void> {
  const grants = useSharingGrants(data, isActive);
  const [selectedId, select] = useState<string>();
  const selected =
    grants.kind === 'ready' ? grants.value.items.find((grant) => grant.grantId === selectedId) : undefined;
  const read = mapReadState(pageRead(grants, `${data.scope}:sharing`), (result: Grants) => result.items);
  const revoke = useManagedWrite({
    run: async () => {
      if (selected === undefined) {
        throw new Error('Select a sharing grant.');
      }
      await data.sharing.revoke(selected.grantId);
      select(undefined);
    },
    success: 'Access revoked',
  });

  const table = collectionSurface<Grant>({
    title: 'Shared automations',
    read,
    columns,
    getRowId: (grant) => grant.grantId,
    activeRowId: selected?.grantId,
    focusRowId: selected?.grantId,
    rowAction: {
      kind: 'local',
      label: (grant) => `Review access to ${grant.agentId} from ${grant.exoWorkspaceId}`,
      onAction: (grant) => select(grant.grantId),
    },
    emptyTitle: 'No active sharing grants.',
  });

  const tab = { id: 'sharing', label: 'Sharing' };

  if (selected === undefined) {
    return { ...tab, body: { kind: 'single', surface: table } };
  }

  const details = detailsSurface({
    fields: [
      detailItems.copyId('Grant ID', selected.grantId),
      detailItems.copyId('Agent', selected.agentId),
      detailItems.copyId('exo workspace', selected.exoWorkspaceId),
      detailItems.text('Routines', selected.routineIds.join(', ') || 'None'),
      detailItems.text('Deployments', selected.deploymentIds.join(', ') || 'None'),
    ],
  });

  return {
    ...tab,
    body: {
      kind: 'single',
      surface: sectionsSurface({ sections: [table, details] }),
      tools: [
        {
          kind: 'mutate',
          id: selected.grantId,
          label: 'Revoke access',
          consequence: 'destructive',
          onRun: revoke,
          confirm: sharingConfirmation(selected.agentId),
        },
      ],
    },
  };
}
