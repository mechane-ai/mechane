import { collectionSurface, detailsSurface, detailItems, tableColumns } from '@mechane-ai/elements/collections';
import type { CollectionSurfaceSpec } from '@mechane-ai/elements/collections';
import { viewportSurface } from '@mechane-ai/elements/content';
import type { PageRead } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';
import type { ConsoleSessionEvidenceArtifact } from '@mechane/protocol';
import { DateTime, Option } from 'effect';
import type { ReactNode } from 'react';
import { captureDetails, captureLabel, CaptureMedia, captureStatus } from '../evidence-capture.tsx';
import type { EvidencePlayback } from '../evidence-capture.tsx';
import { preciseTimeLabel } from '../format.ts';
import { consoleTimestampOptions } from '../record-time.ts';

type Artifact = ConsoleSessionEvidenceArtifact;

export function managedEvidenceSurface({
  href,
  onOpen,
  ...controls
}: Pick<CollectionSurfaceSpec<Artifact>, 'query' | 'pagination' | 'focusRowId'> & {
  readonly href: (artifactId: Artifact['artifactId']) => string;
  readonly onOpen: (artifactId: Artifact['artifactId']) => void;
}) {
  return collectionSurface<Artifact, { readonly items: ReadonlyArray<Artifact> }>({
    ...controls,
    caption: 'Session evidence',
    data: (page) => page.items,
    getRowId: (artifact) => artifact.artifactId,
    rowAction: {
      kind: 'navigation',
      href: (artifact) => href(artifact.artifactId),
      onNavigate: (artifact) => onOpen(artifact.artifactId),
      label: (artifact) =>
        `Open ${captureLabel(artifact.kind).toLowerCase()} from ${preciseTimeLabel(artifact.createdAt)}`,
    },
    columns: [
      tableColumns.primary({ id: 'capture', label: 'Capture', text: (artifact) => captureLabel(artifact.kind) }),
      tableColumns.text({
        id: 'url',
        label: 'URL',
        text: (artifact) => Option.getOrUndefined(artifact.descriptor)?.url,
        isSecondary: true,
      }),
      tableColumns.status({
        id: 'status',
        label: 'Status',
        value: (artifact) => captureStatus(artifact.status).label,
        tone: (artifact) => captureStatus(artifact.status).tone,
      }),
      tableColumns.timestamp({
        id: 'requested',
        label: 'Requested',
        ms: (artifact) => DateTime.toEpochMillis(artifact.createdAt),
        isSecondary: true,
        ...consoleTimestampOptions,
      }),
    ],
    emptyTitle: 'No captures in this session',
    filteredEmptyTitle: 'No matching captures',
  });
}

function artifactDetails(artifact: Artifact) {
  const origin = artifact.origin;

  return [
    ...captureDetails(artifact),
    detailItems.copyId('Artifact ID', artifact.artifactId),
    detailItems.text('Requested', preciseTimeLabel(artifact.createdAt)),
    ...(origin === undefined
      ? [detailItems.text('Execution origin', 'Not recorded')]
      : [
          detailItems.copyId('Workspace', origin.workspaceId),
          detailItems.copyId('Environment', origin.environmentId),
          detailItems.copyId('Session', origin.sessionId),
          detailItems.copyId('Work', origin.workId),
          detailItems.text('Generation', origin.generation),
          detailItems.copyId('Action', origin.actionId),
        ]),
  ];
}

export function ManagedEvidenceRecord({
  read,
  backHref,
  onBack,
  readerId,
  evidenceLink,
  ...playback
}: EvidencePlayback & {
  readonly read: PageRead<Artifact>;
  readonly backHref: string;
  readonly onBack?: (() => void) | undefined;
  readonly readerId?: string | undefined;
  readonly evidenceLink?: string | undefined;
}): ReactNode {
  return (
    <RecordPage
      read={read}
      title={(artifact) => captureLabel(artifact.kind)}
      back={{ label: 'Back to evidence', href: backHref, onBack }}
      scrollRestorationId={readerId}
      actions={evidenceLink === undefined ? [] : [{ kind: 'copy', label: 'evidence link', value: evidenceLink }]}
      body={{
        kind: 'single',
        surface: viewportSurface<Artifact>({
          label: 'Captured media',
          aspectRatio: 'intrinsic',
          render: (artifact) => <CaptureMedia artifact={artifact} {...playback} />,
          below: detailsSurface({ fields: artifactDetails }),
        }),
      }}
    />
  );
}
