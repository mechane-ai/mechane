import { Stack } from '@mechane-ai/elements';
import { DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { MediaViewerPlaceholder } from '@mechane-ai/elements/content';
import { WorkspacePagePlaceholder } from '@mechane-ai/elements/layout';
import type { ReactNode } from 'react';

export function EvidencePagePlaceholder(): ReactNode {
  return <WorkspacePagePlaceholder titleWidth="20ch" placeholder={<EvidenceDetailsPlaceholder />} />;
}

export function EvidenceDetailsPlaceholder(): ReactNode {
  return (
    <Stack>
      <MediaViewerPlaceholder />
      <DetailsPlaceholder rows={4} label="Loading capture details" />
    </Stack>
  );
}
