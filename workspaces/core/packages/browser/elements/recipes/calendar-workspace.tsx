import { Stack, Subheading, Text } from '@mechane-ai/elements';
import { EventMonth, serializeCalendarDate } from '@mechane-ai/elements/forms/dates';
import type { EventMonthProps } from '@mechane-ai/elements/forms/dates';
import { WorkspacePage } from '@mechane-ai/elements/layout';

/**
 * Keep a month grid flush with the workspace edges as a full-bleed WorkspacePage surface, paired with an inset summary
 * showing the selected day's full event names. The caller supplies the events and controls the selected civil date.
 */
export function CalendarWorkspace(calendar: EventMonthProps) {
  const date = serializeCalendarDate(calendar.selected);
  const selected = new Date(`${date}T00:00:00Z`);

  const month = new Intl.DateTimeFormat(calendar.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    selected,
  );

  const day = new Intl.DateTimeFormat(calendar.locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(selected);

  const events = calendar.itemsByDate.get(date) ?? [];

  return (
    <WorkspacePage
      title={`Calendar · ${month}`}
      body={{
        kind: 'summary-and-surface',
        bleed: 'full',
        summary: (
          <Stack isCompact>
            <Subheading>{day}</Subheading>
            {events.length === 0 ? (
              <Text tone="muted">No events on this day.</Text>
            ) : (
              events.map((event) => <Text key={event.id}>{event.label}</Text>)
            )}
          </Stack>
        ),
        surface: <EventMonth {...calendar} />,
      }}
    />
  );
}
