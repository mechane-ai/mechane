import { Row, Stack, Subheading } from '@mechane-ai/elements';
import { MediaViewerPlaceholder } from '@mechane-ai/elements/content';
import { ButtonPlaceholder, SkeletonText } from '@mechane-ai/elements/feedback';
import { Workbench, WorkbenchScroll } from '@mechane-ai/elements/layout';
import { UnsafePageInset, UnsafePageLayout } from '@mechane-ai/elements/unsafe';
import type { ReactNode } from 'react';

export function EvidencePagePlaceholder(): ReactNode {
  return (
    <UnsafePageLayout
      reason="Placeholder mirrors ListPage header with skeleton title and back-link button"
      title={<SkeletonText width="20ch" />}
      leading={<ButtonPlaceholder width="6ch" />}
    >
      <Workbench>
        <WorkbenchScroll label="Evidence">
          <UnsafePageInset reason="Matches evidence detail inset inside WorkbenchScroll while loading">
            <EvidenceDetailsPlaceholder />
          </UnsafePageInset>
        </WorkbenchScroll>
      </Workbench>
    </UnsafePageLayout>
  );
}

export function EvidenceDetailsPlaceholder(): ReactNode {
  return (
    <Stack>
      <Row shouldSpaceBetween>
        <Subheading>
          <SkeletonText width="24ch" />
        </Subheading>
        <ButtonPlaceholder width="8ch" />
      </Row>
      <MediaViewerPlaceholder />
      <SkeletonText lines={4} />
    </Stack>
  );
}
