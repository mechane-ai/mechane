import { Text, TextLink } from '@mechane-ai/elements';
import { EventStrip } from '@mechane-ai/elements/charts/timeline';
import type { EventStripItem, EventStripLane } from '@mechane-ai/elements/charts/timeline';
import { LineageGraph } from '@mechane-ai/elements/kits/research';
import type { LineageNode } from '@mechane-ai/elements/kits/research';
import { PageInset, PageLayout } from '@mechane-ai/elements/layout';
import { useState } from 'react';

type EvidenceEvent = EventStripItem & { readonly href: string; readonly linkLabel: string };

type ResearchHistoryProps = {
  readonly lanes: ReadonlyArray<EventStripLane>;
  readonly events: ReadonlyArray<EvidenceEvent>;
  readonly artifacts: ReadonlyArray<LineageNode>;
};

const clock = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' } as const;

/**
 * Show when research questions, findings, comparisons and decisions appeared. Select an event to open its source thread
 * or evidence. Use a separate lineage graph for explicit artifact parents.
 */
export function ResearchHistory({ lanes, events, artifacts }: ResearchHistoryProps) {
  const [selectedId, select] = useState<string | null>(null);
  const selected = events.find((event) => event.id === selectedId);

  return (
    <PageLayout title="Research history">
      <PageInset>
        <EventStrip
          title="Research timeline"
          locale="en-US"
          description="Points show post times. Bars show recorded task intervals."
          lanes={lanes}
          events={events}
          timeFormat={clock}
          selected={selected?.id ?? null}
          onSelectedChange={select}
        />
        {selected !== undefined && (
          <Text>
            <TextLink href={selected.href}>{selected.linkLabel}</TextLink>
          </Text>
        )}
        {artifacts.length > 0 && (
          <LineageGraph title="Artifact ancestry" locale="en-US" nodes={artifacts} defaultScope="all" />
        )}
      </PageInset>
    </PageLayout>
  );
}
