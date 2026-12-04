import { StreamTimeline } from '@mechane-ai/elements/charts/timeline';
import type { StreamTimelineProps } from '@mechane-ai/elements/charts/timeline';
import { PageLayout } from '@mechane-ai/elements/layout';

type ResearchHistoryProps = Omit<StreamTimelineProps, 'label'> & { readonly title: string };

/**
 * Scan research streams on a shared time axis and follow each stream to its thread. Link each milestone or recorded
 * interval to its exact source, supplying both endpoints only for recorded intervals. Retain existing rows when loading
 * more history.
 */
export function ResearchHistory({ title, ...timeline }: ResearchHistoryProps) {
  return (
    <PageLayout title={title}>
      <StreamTimeline label={title} {...timeline} />
    </PageLayout>
  );
}
