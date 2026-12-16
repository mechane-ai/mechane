import { Button, Row } from '@mechane-ai/elements';
import { collectionSurface, tableColumns } from '@mechane-ai/elements/collections';
import type { CollectionSurfaceSpec } from '@mechane-ai/elements/collections';
import type { ReadState } from '@mechane-ai/elements/feedback';
import type { ReactNode } from 'react';
import { consoleTimestampOptions } from '../record-time.ts';
import { sessionStatus } from './session-status.tsx';

export const MANAGED_NAME_WIDTH_PX = 216;

type Agent = { readonly id: string; readonly name: string; readonly model: string; readonly version: number };
type Session = {
  readonly id: string;
  readonly title: string | null;
  readonly status: string;
  readonly updatedAt: string;
};
type Navigation<Row extends object> = Pick<CollectionSurfaceSpec<Row>, 'pagination' | 'query'> & {
  readonly read: ReadState<ReadonlyArray<Row>>;
  readonly href: (id: string) => string;
  readonly onOpen: (id: string) => void;
};

export function managedAgentSurface({ href, onOpen, ...controls }: Navigation<Agent>) {
  return collectionSurface<Agent>({
    ...controls,
    caption: 'Directory',
    getRowId: (agent) => agent.id,
    rowAction: {
      kind: 'navigation',
      href: (agent) => href(agent.id),
      onNavigate: (agent) => onOpen(agent.id),
      label: (agent) => `Open ${agent.name || agent.id}`,
    },
    columns: [
      tableColumns.primary({ id: 'agent', label: 'Agent', text: (agent) => agent.name || agent.id }),
      tableColumns.text({ id: 'model', label: 'Model', text: (agent) => agent.model, isSecondary: true }),
      tableColumns.number({
        id: 'version',
        label: 'Version',
        value: (agent) => agent.version,
        locale: 'en-US',
        format: { useGrouping: false },
      }),
    ],
    emptyTitle: 'No agents in this workspace',
    filteredEmptyTitle: 'No matching records.',
  });
}

type SessionColumns = {
  readonly computerLink: (sessionId: string) => { readonly href: string; readonly onNavigate: () => void };
  readonly activeSessionId?: string | null | undefined;
  readonly queuedSessionIds?: ReadonlyArray<string> | undefined;
};

function sessionColumns({
  computerLink,
  activeSessionId,
  queuedSessionIds,
}: SessionColumns): CollectionSurfaceSpec<Session>['columns'] {
  function status(session: Session) {
    const queueIndex = queuedSessionIds?.indexOf(session.id) ?? -1;

    return sessionStatus({
      status: session.status,
      isExecuting: session.id === activeSessionId,
      queuePosition: queueIndex + 1,
    });
  }

  return [
    tableColumns.primary({
      id: 'session',
      label: 'Session',
      width: MANAGED_NAME_WIDTH_PX,
      text: (session) => session.title || session.id,
    }),
    tableColumns.status({
      id: 'status',
      label: 'Status',
      value: (session) => status(session).label,
      tone: (session) => status(session).tone,
    }),
    tableColumns.timestamp({
      id: 'updated',
      label: 'Updated (UTC)',
      ms: (session) => Date.parse(session.updatedAt),
      ...consoleTimestampOptions,
      fallback: 'Unknown time',
      isSecondary: true,
    }),
    tableColumns.link({
      id: 'computer',
      label: 'Computer',
      text: () => 'Inspect',
      href: (session) => computerLink(session.id).href,
      onNavigate: (session) => computerLink(session.id).onNavigate(),
    }),
  ];
}

export function managedSessionSurface({
  href,
  onOpen,
  computerLink,
  activeSessionId,
  queuedSessionIds,
  ...controls
}: Navigation<Session> & SessionColumns) {
  return collectionSurface<Session>({
    ...controls,
    caption: 'Sessions',
    getRowId: (session) => session.id,
    rowAction: {
      kind: 'navigation',
      href: (session) => href(session.id),
      onNavigate: (session) => onOpen(session.id),
      label: (session) => `Open ${session.title || session.id}`,
    },
    columns: sessionColumns({ computerLink, activeSessionId, queuedSessionIds }),
    emptyTitle: 'No sessions yet',
    emptyMessage: 'Start a session to work with this agent.',
    filteredEmptyTitle: 'No matching records.',
  });
}

export function SessionPagination({
  onPrevious,
  onNext,
}: {
  readonly onPrevious?: (() => void) | undefined;
  readonly onNext?: (() => void) | undefined;
}): ReactNode {
  if (onPrevious === undefined && onNext === undefined) {
    return null;
  }

  return (
    <Row>
      <Button type="button" onClick={onPrevious} disabled={onPrevious === undefined}>
        Previous
      </Button>
      <Button type="button" onClick={onNext} disabled={onNext === undefined}>
        Next
      </Button>
    </Row>
  );
}
