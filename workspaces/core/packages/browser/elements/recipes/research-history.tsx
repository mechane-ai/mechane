import { EventStrip } from '@mechane-ai/elements/charts/timeline';
import type { EventStripItem, EventStripLane } from '@mechane-ai/elements/charts/timeline';
import { PageInset, PageLayout } from '@mechane-ai/elements/layout';

type ResearchEvent = EventStripItem & { readonly href: string };

type ResearchHistoryProps = {
  readonly title: string;
  readonly lanes: ReadonlyArray<EventStripLane>;
  readonly events: ReadonlyArray<ResearchEvent>;
  readonly openSource: (href: string) => void;
};

const clock = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' } as const;

/**
 * Show one kind of research event, such as decisions, with lanes for its groups. Inspect events with the arrow keys and
 * open their source pages with Enter or a press.
 */
export function ResearchHistory({ title, lanes, events, openSource }: ResearchHistoryProps) {
  function activateEvent(id: string): void {
    const event = events.find((candidate) => candidate.id === id);

    if (event !== undefined) {
      openSource(event.href);
    }
  }

  return (
    <PageLayout title={title}>
      <PageInset>
        <EventStrip
          title="Timeline"
          locale="en-US"
          lanes={lanes}
          events={events}
          timeFormat={clock}
          onSelectedChange={activateEvent}
        />
      </PageInset>
    </PageLayout>
  );
}
