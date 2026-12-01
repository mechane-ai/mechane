import type { WaterfallItem } from '@mechane-ai/elements/charts/timeline';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import { AppShell, Navigation, NavigationLink, NavigationRail, SidebarBrand } from '@mechane-ai/elements/layout';
import { Activity, BarChart3, Files } from 'lucide-react';
import { useState } from 'react';
import { SessionTimeline } from '../../recipes/session-timeline.tsx';
import { WorkspaceFiles } from '../../recipes/workspace-files.tsx';
import type { FileRead, WorkspaceFile } from '../../recipes/workspace-files.tsx';
import { WorkspaceReport } from '../../recipes/workspace-report.tsx';
import type { ReportDay } from '../../recipes/workspace-report.tsx';
import { useStoryLocation } from '../../src/stories/recipes/use-story-location.ts';

const files: ReadonlyArray<WorkspaceFile> = [
  {
    id: 'rehearsal',
    name: 'Launch rehearsal.mp4',
    kind: 'Video',
    size: '4.2 GB',
    modified: 'Nov 30, 2026',
    uploader: 'Alex Rivera',
    path: '/Shared/Recordings/Launch rehearsal.mp4',
  },
  {
    id: 'profile',
    name: 'deployment-latency-by-region-and-release-channel.ndjson',
    kind: 'Dataset',
    size: '824 MB',
    modified: 'Nov 28, 2026',
    uploader: 'Release agent',
    path: '/Shared/Reports/2026/November/deployment-latency-by-region-and-release-channel.ndjson',
  },
  {
    id: 'brief',
    name: 'Release brief.pdf',
    kind: 'Document',
    size: '98 KB',
    modified: 'Nov 26, 2026',
    uploader: 'Sam Lee',
    path: '/Shared/Documents/Release brief.pdf',
  },
];

const days: ReadonlyArray<ReportDay> = Array.from({ length: 14 }, (_, index) => ({
  date: `2026-11-${17 + index}`,
  runs: 12 + (index % 6),
  failed: index % 3,
  queueSeconds: index === 7 ? null : 3 + (index % 5),
  executionSeconds: index === 7 ? null : 52 + ((index * 17) % 29),
}));

const steps: ReadonlyArray<WaterfallItem> = [
  {
    id: 'read',
    label: 'Read work item',
    detail: 'Loaded the assigned issue',
    summary: '84 ms',
    geometry: { kind: 'interval', start: 0, end: 84 },
  },
  {
    id: 'inspect',
    label: 'Inspect calendar',
    detail: 'Fetched three changed events',
    summary: '650 ms',
    geometry: { kind: 'interval', start: 84, end: 734 },
  },
  {
    id: 'write',
    label: 'Update events',
    detail: 'Stored all three changes',
    summary: '216 ms',
    geometry: { kind: 'interval', start: 734, end: 950 },
  },
  {
    id: 'usage',
    label: 'Provider usage',
    detail: 'The provider did not report timing',
    summary: 'Unknown',
    geometry: { kind: 'unavailable' },
  },
];

const pages = [
  { id: 'report', label: 'Deployment timings', icon: <BarChart3 size={16} aria-hidden /> },
  { id: 'session', label: 'Calendar sync session', icon: <Activity size={16} aria-hidden /> },
  { id: 'files', label: 'Files', icon: <Files size={16} aria-hidden /> },
] as const;

const workspaces = [
  { value: 'research', label: 'Research' },
  { value: 'sandbox', label: 'Sandbox' },
] as const;

type GalleryPage = (typeof pages)[number]['id'];
type FileExample = 'populated' | 'empty' | 'pending' | 'failed';

function href(page: GalleryPage, id?: string): string {
  return id === undefined ? `#gallery/${page}` : `#gallery/${page}/${encodeURIComponent(id)}`;
}

export function WorkspaceGallery({
  initial,
  fileExample = 'populated',
}: {
  readonly initial: GalleryPage;
  readonly fileExample?: FileExample;
}) {
  const hash = useStoryLocation();
  const [, path, id] = hash.split('/');
  const active = pages.find((page) => page.id === path)?.id ?? initial;
  const isReport = active === 'report';
  const links = pages.filter((page) => (page.id === 'report') === isReport);
  const [workspace, setWorkspace] = useState<(typeof workspaces)[number]['value']>('research');
  const [hasRetried, setHasRetried] = useState(false);
  const isSandbox = workspace === 'sandbox';
  const visibleDays = isSandbox ? days.slice(-3) : days;
  const records = isSandbox || fileExample === 'empty' ? [] : files;

  const read: FileRead =
    fileExample === 'failed' && !hasRetried
      ? { status: 'failed', retry: () => setHasRetried(true) }
      : fileExample === 'pending'
        ? { status: 'pending' }
        : { status: 'ready', files: records };

  const selectedDay = visibleDays.find((day) => day.date === id);
  const selectedFile = read.status === 'ready' ? read.files.find((file) => file.id === id) : undefined;

  return (
    <AppShell
      rail={
        <NavigationRail
          label="Areas"
          links={[
            { label: 'Reports', icon: <BarChart3 size={16} aria-hidden />, href: href('report'), isCurrent: isReport },
            { label: 'Workspace', icon: <Files size={16} aria-hidden />, href: href('files'), isCurrent: !isReport },
          ]}
        />
      }
      sidebarHeader={<SidebarBrand title="Operations" />}
      sidebarControls={
        <Field.Root>
          <Field.Label>Workspace</Field.Label>
          <SelectControl
            label="Workspace"
            value={workspace}
            items={workspaces}
            onValueChange={(next) => {
              if (next !== null) {
                setWorkspace(next);

                globalThis.location.hash = href(active);
              }
            }}
          />
        </Field.Root>
      }
      sidebar={
        <Navigation label="Workspace pages">
          {links.map((page) => (
            <NavigationLink key={page.id} href={href(page.id)} icon={page.icon} isSelected={active === page.id}>
              {page.label}
            </NavigationLink>
          ))}
        </Navigation>
      }
    >
      {active === 'report' && (
        <WorkspaceReport
          days={visibleDays}
          {...(selectedDay !== undefined && { selectedDay })}
          dayHref={(day) => href('report', day.date)}
          reportHref={href('report')}
        />
      )}
      {active === 'files' && (
        <WorkspaceFiles
          read={read}
          {...(selectedFile !== undefined && { selectedFile })}
          fileHref={(file) => href('files', file.id)}
          folderHref={href('files')}
        />
      )}
      {active === 'session' && (
        <SessionTimeline
          key={workspace}
          title="Calendar sync session"
          steps={isSandbox ? steps.slice(0, 1) : steps}
          durationMs={950}
        />
      )}
    </AppShell>
  );
}
