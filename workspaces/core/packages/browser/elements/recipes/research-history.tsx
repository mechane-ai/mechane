import { StreamTimeline } from '@mechane-ai/elements/charts/timeline';
import type { StreamTimelineProps } from '@mechane-ai/elements/charts/timeline';
import { WorkspacePage } from '@mechane-ai/elements/layout';

type ResearchHistoryProps = Omit<StreamTimelineProps, 'label'> & { readonly title: string };

/**
 * Place research streams on a shared time axis. Supply each milestone’s source and each reported interval’s launch and
 * result. Keep loaded records in place while older history arrives.
 */
export function ResearchHistory({ title, ...timeline }: ResearchHistoryProps) {
  return (
    <WorkspacePage
      title={title}
      body={{ kind: 'single', bleed: 'full', surface: <StreamTimeline label={title} {...timeline} /> }}
    />
  );
}
