import { Text } from '@mechane-ai/elements';
import { CollectionSection } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import { ContentTabs } from '@mechane-ai/elements/navigation';

type WorkspaceView = 'overview' | 'activity';
type WorkspaceEvent = { readonly id: string; readonly description: string };

type WorkspaceProps = {
  readonly project: string;
  readonly summary: string;
  readonly owner: string;
  readonly events: ReadonlyArray<WorkspaceEvent>;
  readonly overviewHref: string;
  readonly activityHref: string;
  readonly currentView: WorkspaceView;
  readonly onSelectView?: (view: WorkspaceView) => void;
};

const eventColumns = [
  { id: 'description', label: 'Activity', role: 'primary', cell: (event) => event.description },
] satisfies ReadonlyArray<DataTableColumn<WorkspaceEvent>>;

/**
 * Build a tabbed workspace with route-backed WorkspacePage tabs, local ContentTabs inside the overview route, and a
 * header-searchable CollectionSection in the activity route. Keep route selection in the router and use ContentTabs for
 * panels within a route.
 */
export function TabbedWorkspace({
  project,
  summary,
  owner,
  events,
  overviewHref,
  activityHref,
  currentView,
  onSelectView,
}: WorkspaceProps) {
  return (
    <WorkspacePage
      title={project}
      body={{
        kind: 'tabs',
        label: 'Project views',
        selectedId: currentView,
        ...(onSelectView !== undefined && { onSelectTab: onSelectView }),
        tabs: [
          {
            id: 'overview',
            label: 'Overview',
            href: overviewHref,
            content: {
              kind: 'single',
              surface: (
                <ContentTabs
                  label="Project details"
                  items={[
                    { id: 'summary', label: 'Summary', content: <Text>{summary}</Text> },
                    { id: 'ownership', label: 'Ownership', content: <Text>{owner}</Text> },
                  ]}
                />
              ),
            },
          },
          {
            id: 'activity',
            label: 'Activity',
            href: activityHref,
            content: {
              kind: 'single',
              bleed: 'full',
              surface: (
                <CollectionSection
                  title="Activity"
                  read={{ state: 'ready', rows: events }}
                  columns={eventColumns}
                  getRowId={(event) => event.id}
                  hideHeaders
                  query={{
                    mode: 'local',
                    search: (event) => event.description,
                    filters: { reason: 'Activity entries are searched by description without categorical fields.' },
                  }}
                  empty="No activity yet."
                  filteredEmpty="No matching activity."
                />
              ),
            },
          },
        ],
      }}
    />
  );
}
