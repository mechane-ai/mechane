import { Row, Stack, Subheading } from '@mechane-ai/elements';
import { MediaViewerPlaceholder } from '@mechane-ai/elements/content';
import { WorkspacePagePlaceholder } from '@mechane-ai/elements/layout';
import { UnsafeButtonPlaceholder, UnsafeSkeletonText } from '@mechane-ai/elements/unsafe';
import type { ReactNode } from 'react';

const detailsReason = 'Reserves evidence artifact heading and metadata geometry while capture details load';

export function EvidencePagePlaceholder(): ReactNode {
  return <WorkspacePagePlaceholder titleWidth="20ch" placeholder={<EvidenceDetailsPlaceholder />} />;
}

export function EvidenceDetailsPlaceholder(): ReactNode {
  return (
    <Stack>
      <Row shouldSpaceBetween>
        <Subheading>
          <UnsafeSkeletonText reason={detailsReason} width="24ch" />
        </Subheading>
        <UnsafeButtonPlaceholder reason={detailsReason} width="8ch" />
      </Row>
      <MediaViewerPlaceholder />
      <UnsafeSkeletonText reason={detailsReason} lines={4} />
    </Stack>
  );
}
