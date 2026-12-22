import { collectionSurface, tableColumns } from '@mechane-ai/elements/collections';
import { mapReadState } from '@mechane-ai/elements/feedback';
import type { ReadState } from '@mechane-ai/elements/feedback';
import { readingSurface, sectionsSurface } from '@mechane-ai/elements/layout';
import type { ProgramAccess } from '@mechane/protocol';

type Permission = ProgramAccess['authors'][number] | ProgramAccess['executions'][number];

export type ProgramAccessProps = {
  readonly access: ReadState<ProgramAccess>;
  readonly sessionHref: (session: string) => string;
  readonly onOpenSession: (session: string) => void;
};

function permissionLabel(permission: Permission) {
  if ('grantId' in permission) {
    return 'Run active revision';
  }

  return permission.canActivate ? 'Edit, test, activate' : 'Edit and test';
}

export function programAccessSurface({ access, sessionHref, onOpenSession }: ProgramAccessProps) {
  const table = collectionSurface<Permission>({
    read: mapReadState(access, ({ authors, executions }: ProgramAccess) => [...authors, ...executions]),
    caption: 'Configured permissions',
    emptyTitle: 'No permissions configured',
    getRowId: (item) => ('grantId' in item ? item.grantId : item.sessionId),
    rowAction: {
      kind: 'navigation',
      label: (item) => `Open session ${item.sessionId}`,
      href: (item) => sessionHref(item.sessionId),
      onNavigate: (item) => onOpenSession(item.sessionId),
    },
    columns: [
      tableColumns.primary({ id: 'permission', label: 'Permission', text: permissionLabel }),
      tableColumns.copyId({ id: 'session', label: 'Session ID', value: (item) => item.sessionId }),
      tableColumns.copyId({
        id: 'grant',
        label: 'exo grant ID',
        value: (item) => ('grantId' in item ? item.grantId : undefined),
        fallback: 'Not required',
      }),
    ],
  });

  const guidance = readingSurface({
    sections: [
      {
        body: 'Live runs require an active, tested revision and a current exo message grant. Expired or revoked grants may still appear here.',
      },
      {
        body: 'Use mechane program grant or mechane program revoke. Specify --session for a dedicated author session or --grant for live runs.',
      },
    ],
  });

  return sectionsSurface({ sections: [table, guidance] });
}
