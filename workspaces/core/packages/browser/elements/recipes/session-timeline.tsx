import { Text } from '@mechane-ai/elements';
import { Waterfall } from '@mechane-ai/elements/charts/timeline';
import type { WaterfallItem } from '@mechane-ai/elements/charts/timeline';
import { Details } from '@mechane-ai/elements/collections';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import { useId, useState } from 'react';

type SessionProps = {
  readonly title: string;
  readonly steps: ReadonlyArray<WaterfallItem>;
  readonly durationMs: number;
};

const milliseconds = { style: 'unit', unit: 'millisecond', unitDisplay: 'short' } as const;

/**
 * Inspect an agent session's measured activity on a waterfall timeline. Selecting a step by mouse or keyboard reveals
 * its exact recorded result. A step with missing endpoints stays unavailable.
 */
export function SessionTimeline({ title, steps, durationMs }: SessionProps) {
  const detailsId = useId();
  const [selectedId, select] = useState<string | null>(null);
  const selected = steps.find((step) => step.id === selectedId);

  return (
    <WorkspacePage
      title={title}
      body={{
        kind: 'summary-and-surface',
        summary: (
          <div id={detailsId}>
            {selected === undefined ? (
              <Text tone="muted">Select a step to inspect its recorded result.</Text>
            ) : (
              <Details
                items={[
                  { label: 'Step', value: selected.label },
                  { label: 'Result', value: selected.detail },
                  { label: 'Duration', value: selected.summary },
                ]}
              />
            )}
          </div>
        ),
        surface: (
          <Waterfall
            title="Session timeline"
            items={steps.map((step) => ({ ...step, controls: detailsId }))}
            start={0}
            end={durationMs}
            locale="en-US"
            rowLabel="Step"
            summaryLabel="Duration"
            emptyLabel="No recorded activity."
            offsetFormat={milliseconds}
            selected={selectedId}
            onSelectedChange={select}
            onClearSelection={() => select(null)}
          />
        ),
      }}
    />
  );
}
