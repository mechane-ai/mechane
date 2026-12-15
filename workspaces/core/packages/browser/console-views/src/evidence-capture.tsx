import { Button, Muted, Status } from '@mechane-ai/elements';
import { detailItems } from '@mechane-ai/elements/collections';
import type { DetailItem } from '@mechane-ai/elements/collections';
import { MediaViewer, MediaViewerPlaceholder } from '@mechane-ai/elements/content';
import { EmptyState } from '@mechane-ai/elements/feedback';
import type { StatusSpec } from '@mechane-ai/elements/layout';
import type { EvidenceArtifact, EvidenceDescriptor } from '@mechane/protocol';
import { Duration, Option } from 'effect';
import type { ReactNode } from 'react';
import { durationLabel, preciseTimeLabel } from './format.ts';

export type EvidencePlayback = {
  readonly contentSrc: string;
  readonly mediaAttempt: number;
  readonly mediaFailure?: 'expired' | 'unavailable' | undefined;
  readonly onMediaError: () => void;
  readonly onRetryMedia: () => void;
};

type RecordedCapture = Pick<EvidenceArtifact, 'kind' | 'status' | 'descriptor' | 'failureReason'>;

export function captureLabel(kind: EvidenceArtifact['kind']): string {
  return kind === 'screenshot' ? 'Screenshot' : 'Screen recording';
}

export function captureStatus(status: EvidenceArtifact['status']): StatusSpec {
  switch (status) {
    case 'ready':
      return { label: 'Captured', tone: 'neutral' };
    case 'pending':
      return { label: 'Capturing', tone: 'neutral' };
    case 'failed':
      return { label: 'Failed', tone: 'negative' };
  }
}

export function captureDetails(artifact: RecordedCapture): ReadonlyArray<DetailItem> {
  if (artifact.status !== 'ready' || Option.isNone(artifact.descriptor)) {
    return [];
  }

  const descriptor = artifact.descriptor.value;
  const { provenance } = descriptor;
  const items = [
    detailItems.text('Captured', preciseTimeLabel(descriptor.capturedAt)),
    detailItems.text('Captured URL', descriptor.url),
    detailItems.text('Dimensions', `${descriptor.widthPixels} × ${descriptor.heightPixels} pixels`),
  ];

  if (artifact.kind === 'recording') {
    items.push(detailItems.text('Duration', durationLabel(Duration.toMillis(descriptor.duration))));
  }

  items.push(
    detailItems.text('Media', `${descriptor.mediaType} · ${descriptor.sizeBytes.toLocaleString('en-US')} bytes`),
  );

  if (provenance._tag === 'ObservedGit') {
    items.push(
      detailItems.copyId('Source revision', provenance.head),
      detailItems.text('Working tree', provenance.isDirty ? 'Uncommitted changes observed' : 'Clean at capture'),
      detailItems.text('Dirty patch hash', Option.getOrUndefined(provenance.dirtyPatchSha256), {
        fallback: 'Not recorded',
      }),
    );
  } else {
    items.push(detailItems.text('Source revision', `Unknown — ${provenance.reason}`));
  }

  items.push(detailItems.copyId('Content hash', descriptor.sha256));

  return items;
}

export function CaptureMedia({
  artifact,
  ...playback
}: EvidencePlayback & { readonly artifact: RecordedCapture }): ReactNode {
  if (artifact.status === 'pending') {
    return (
      <>
        <MediaViewerPlaceholder />
        <Status role="status">The capture is in progress. This page updates when the capture is stored.</Status>
      </>
    );
  }

  if (artifact.status === 'failed') {
    return (
      <EmptyState role="alert" title="Capture failed">
        {Option.getOrElse(artifact.failureReason, () => 'The capture could not be stored.')}
      </EmptyState>
    );
  }

  const descriptor = Option.getOrUndefined(artifact.descriptor);

  if (descriptor === undefined) {
    return <Muted>Media details are unavailable for this capture.</Muted>;
  }

  return <RecordedMedia kind={artifact.kind} descriptor={descriptor} {...playback} />;
}

function RecordedMedia({
  kind,
  descriptor,
  contentSrc,
  mediaAttempt,
  mediaFailure,
  onMediaError,
  onRetryMedia,
}: EvidencePlayback & { readonly kind: EvidenceArtifact['kind']; readonly descriptor: EvidenceDescriptor }): ReactNode {
  switch (mediaFailure) {
    case 'expired':
      return <EmptyState title="Capture expired">The stored media has expired.</EmptyState>;
    case 'unavailable':
      return (
        <EmptyState title="Could not load the capture" action={<Button onClick={onRetryMedia}>Try again</Button>}>
          Check your connection and workspace access, then retry.
        </EmptyState>
      );
    case undefined:
      return (
        <MediaViewer
          key={mediaAttempt}
          kind={kind === 'screenshot' ? 'image' : 'video'}
          src={contentSrc}
          label={`${captureLabel(kind)} of ${descriptor.url}`}
          widthPixels={descriptor.widthPixels}
          heightPixels={descriptor.heightPixels}
          onError={onMediaError}
        />
      );
  }
}
