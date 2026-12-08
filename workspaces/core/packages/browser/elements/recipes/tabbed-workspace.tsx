import { CollectionSection, Details } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import { WorkspacePage } from '@mechane-ai/elements/layout';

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
 * Build a tabbed workspace with route-backed WorkspacePage tabs, a reading-width details overview, and a
 * header-searchable CollectionSection in the activity route. Keep route selection in the router.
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
              bleed: 'reading',
              surface: (
                <Details
                  items={[
                    { label: 'Summary', value: summary },
                    { label: 'Owner', value: owner },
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
                  read={{ status: 'ready', data: events }}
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
