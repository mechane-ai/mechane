import * as stylex from '@stylexjs/stylex';
import { ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { RouteLink } from '../../../core/src/index.ts';
import { useRowWindow } from '../../../foundations/src/use-row-window.ts';
import { timeAxisTicks } from '../plot/plot-layout.ts';
import type { NumericDomain } from '../plot/scale.ts';
import { STREAM_TARGET_SIZE_PX, streamTimePosition } from './stream-timeline-layout.ts';
import type { StreamTimelineMark } from './stream-timeline-layout.ts';
import { streamStyles as styles } from './stream-timeline-styles.ts';
import { StreamTrack } from './stream-track.tsx';
import type { FollowStreamLink, StreamTimelinePosition } from './stream-track.tsx';

export type StreamTimelineRow = {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly marks: ReadonlyArray<StreamTimelineMark>;
};

export type StreamTimelineProps = {
  readonly label: string;
  readonly rows: ReadonlyArray<StreamTimelineRow>;
  readonly domain: NumericDomain;
  readonly locale: string;
  readonly timeZone: string;
  readonly status?: 'loading' | 'ready' | undefined;
  readonly onEndReached?: (() => void) | undefined;
  readonly endContent?: ReactNode;
  readonly onNavigate?: ((href: string, position: StreamTimelinePosition) => void) | undefined;
  readonly restorePosition?: StreamTimelinePosition | undefined;
};

type InspectionKind = 'pointer' | 'focus' | 'popup';
type Inspection = { readonly domain: NumericDomain; readonly held: ReadonlyMap<InspectionKind, StreamTimelineRow> };
const AXIS_HEIGHT = 40;
const DAY_MS = 86_400_000;

function streamInputError(rows: ReadonlyArray<StreamTimelineRow>, domain: NumericDomain): string | undefined {
  function validTime(timestamp: number): boolean {
    return Number.isFinite(new Date(timestamp).getTime());
  }

  if (!validTime(domain[0]) || !validTime(domain[1]) || domain[0] >= domain[1]) {
    return 'The time axis needs a finite, increasing date range.';
  }

  const ids = new Set<string>();

  for (const row of rows) {
    if (ids.has(row.id)) {
      return `Duplicate stream or source identifier: ${row.id}.`;
    }

    ids.add(row.id);

    for (const mark of row.marks) {
      if (ids.has(mark.id)) {
        return `Duplicate stream or source identifier: ${mark.id}.`;
      }

      ids.add(mark.id);

      const isInvalidEnd = mark.end !== undefined && (!validTime(mark.end) || mark.end < mark.start);

      if (!validTime(mark.start) || isInvalidEnd) {
        return `Source ${mark.label} needs valid, ordered timestamps.`;
      }
    }
  }

  return undefined;
}

export function StreamTimeline(props: StreamTimelineProps): ReactNode {
  const error = useMemo(() => streamInputError(props.rows, props.domain), [props.rows, props.domain]);

  if (error !== undefined) {
    return (
      <div role="alert" {...stylex.props(styles.state)}>
        {error}
      </div>
    );
  }

  return <StreamTimelineView {...props} />;
}

function StreamTimelineView({
  label,
  rows,
  domain,
  locale,
  timeZone,
  status = 'ready',
  onEndReached,
  endContent,
  onNavigate,
  restorePosition,
}: StreamTimelineProps): ReactNode {
  const viewport = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const isCompact = viewportWidth < 560;
  const gutter = isCompact ? 0 : Math.min(280, Math.max(160, Math.round(viewportWidth * 0.27)));
  const columns = isCompact ? 'minmax(0, 1fr)' : `${gutter}px minmax(0, 1fr)`;
  const width = viewportWidth - gutter;
  const [focusRow, setFocusRow] = useState<string>();
  const [inspection, setInspection] = useState<Inspection>();
  const [scrolledTo, setScrolledTo] = useState<StreamTimelinePosition>();
  const [restored, setRestored] = useState<StreamTimelinePosition>();
  const pending = restorePosition === restored ? undefined : restorePosition;
  const rowHeight = isCompact ? 92 : 52;
  const focusIndex = rows.findIndex((row) => row.id === focusRow);
  const restoreIndex = pending === undefined ? -1 : rows.findIndex((row) => row.id === pending.rowId);

  const rowWindow = useRowWindow({
    isEnabled: true,
    viewport,
    count: rows.length,
    keyOf: (index) => rows[index]?.id ?? String(index),
    estimate: rowHeight,
    margin: AXIS_HEIGHT,
    keep: () => [focusIndex - 1, focusIndex, focusIndex + 1, restoreIndex],
    onEnd: status === 'ready' ? onEndReached : undefined,
  });

  useLayoutEffect(() => {
    const root = viewport.current;

    if (root === null) {
      return;
    }

    const element = root;

    function measure() {
      setViewportWidth(element.clientWidth);
    }

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (pending === undefined || restoreIndex < 0) {
      return;
    }

    if (viewport.current === null || width === 0) {
      return;
    }

    viewport.current.scrollTop =
      pending.rowOffset === undefined ? pending.scrollTop : AXIS_HEIGHT + restoreIndex * rowHeight - pending.rowOffset;

    lastScrollTop.current = viewport.current.scrollTop;

    setScrolledTo(pending);
  }, [pending, restoreIndex, rowHeight, width, rows.length]);

  useLayoutEffect(() => {
    if (pending !== undefined && scrolledTo === pending && pending.rowId === pending.id) {
      const anchor = viewport.current?.querySelector<HTMLAnchorElement>(`#${CSS.escape(pending.id)}`);

      if (anchor instanceof HTMLAnchorElement) {
        anchor.focus({ preventScroll: true });
        setRestored(pending);
      }
    }
  });

  const lastLayout = useRef({ rows, rowHeight });

  useLayoutEffect(() => {
    const previous = lastLayout.current;
    lastLayout.current = { rows, rowHeight };
    const root = viewport.current;

    if (rows === previous.rows && rowHeight === previous.rowHeight) {
      return;
    }

    if (root === null || pending !== undefined) {
      return;
    }

    const scrollTop = lastScrollTop.current;
    const firstVisible = Math.floor(scrollTop / previous.rowHeight);
    const lastVisible = Math.floor((scrollTop + root.clientHeight - AXIS_HEIGHT) / previous.rowHeight);
    const activeRow = inspection?.held.get('popup') ?? inspection?.held.get('pointer');
    const activeId = focusRow ?? activeRow?.id;
    const activeIndex = previous.rows.findIndex((row) => row.id === activeId);
    const hasVisibleFocus = activeIndex >= firstVisible && activeIndex <= lastVisible;

    if (scrollTop === 0 && !hasVisibleFocus) {
      return;
    }

    const previousIndex = hasVisibleFocus ? activeIndex : firstVisible;
    const anchor = previous.rows[previousIndex];

    if (anchor === undefined) {
      return;
    }

    const nextIndex = rows.findIndex((row) => row.id === anchor.id);

    if (nextIndex !== -1) {
      root.scrollTop = scrollTop + nextIndex * rowHeight - previousIndex * previous.rowHeight;
      lastScrollTop.current = root.scrollTop;
    }
  }, [rows, rowHeight, pending, focusRow, inspection]);

  const heldRows = Array.from(inspection?.held.values() ?? []).filter((previous) => {
    const current = rows.find((row) => row.id === previous.id);

    if (current === undefined) {
      return false;
    }

    if (current.marks === previous.marks) {
      return true;
    }

    const currentIds = new Set(current.marks.map((mark) => mark.id));

    return previous.marks.every((mark) => currentIds.has(mark.id));
  });

  const displayedDomain = heldRows.length > 0 ? (inspection?.domain ?? domain) : domain;

  const ticks = useMemo(() => {
    if (width <= STREAM_TARGET_SIZE_PX) {
      return [];
    }

    const span = displayedDomain[1] - displayedDomain[0];

    const date: Intl.DateTimeFormatOptions =
      span <= DAY_MS ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' };

    const axisTicks = timeAxisTicks({
      domain: displayedDomain,
      length: width - STREAM_TARGET_SIZE_PX,
      timeFormat: { ...date, timeZone },
      locale,
    });

    return axisTicks.values.map((timestamp, index) => ({
      timestamp,
      x: streamTimePosition({ timestamp, domain: displayedDomain, widthPx: width }),
      label: axisTicks.labels[index],
    }));
  }, [displayedDomain, width, timeZone, locale]);

  const clock = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone }),
    [locale, timeZone],
  );

  const zoneLabel = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'longGeneric' });

    return formatter.formatToParts(0).find((part) => part.type === 'timeZoneName')?.value ?? timeZone;
  }, [locale, timeZone]);

  function inspect(kind: InspectionKind, isActive: boolean, row: StreamTimelineRow) {
    setInspection((previous) => {
      const current = previous?.held.get(kind);

      if (isActive && current?.id === row.id) {
        return previous;
      }

      if (!isActive && current?.id !== row.id) {
        return previous;
      }

      const held = new Map(previous?.held);

      if (isActive) {
        held.set(kind, row);
      } else {
        held.delete(kind);
      }

      return held.size > 0 ? { domain: displayedDomain, held } : undefined;
    });
  }

  return (
    <div
      ref={viewport}
      onScroll={(event) => {
        lastScrollTop.current = event.currentTarget.scrollTop;
      }}
      role="region"
      aria-label={label}
      aria-busy={status === 'loading'}
      {...stylex.props(styles.viewport)}
    >
      <div {...stylex.props(styles.grid(columns), styles.axis)}>
        {!isCompact && <span {...stylex.props(styles.axisLabel)}>{zoneLabel}</span>}
        <div {...stylex.props(styles.track)}>
          <svg role="img" aria-label={`Time axis in ${timeZone}`} width="100%" height={AXIS_HEIGHT}>
            {isCompact && (
              <text x={8} y={12} {...stylex.props(styles.axisText)}>
                {zoneLabel}
              </text>
            )}
            {ticks.map(({ timestamp, x, label: tickLabel }) => (
              <g key={timestamp}>
                <line x1={x} x2={x} y1={32} y2={40} {...stylex.props(styles.gridLine)} />
                <text
                  x={x}
                  y={27}
                  textAnchor={x < 35 ? 'start' : x > width - 35 ? 'end' : 'middle'}
                  {...stylex.props(styles.axisText)}
                >
                  {tickLabel}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>
      {status === 'loading' && rows.length === 0 && (
        <>
          <div role="status" {...stylex.props(styles.state)}>
            Loading streams…
          </div>
          {Array.from({ length: 6 }, (_, index) => (
            <div aria-hidden="true" key={index} {...stylex.props(styles.grid(columns), styles.body(rowHeight))}>
              <span {...stylex.props(styles.placeholder)} />
              <span {...stylex.props(styles.placeholder)} />
            </div>
          ))}
        </>
      )}
      {status === 'ready' && rows.length === 0 && <div {...stylex.props(styles.state)}>No streams in this view.</div>}
      <div role="list" aria-label={label} {...stylex.props(styles.body(rows.length * rowHeight))}>
        {rowWindow.items.map(({ index }) => {
          const start = index * rowHeight;
          const supplied = rows[index];

          if (supplied === undefined) {
            return null;
          }

          const row = heldRows.find((record) => record.id === supplied.id) ?? supplied;

          const follow: FollowStreamLink = (event, { id, href }, groupIndex) => {
            if (onNavigate === undefined || event.defaultPrevented || event.button !== 0) {
              return;
            }

            const hasCommand = event.metaKey || event.ctrlKey;

            if (hasCommand || event.altKey || event.shiftKey) {
              return;
            }

            event.preventDefault();

            const scrollTop = viewport.current?.scrollTop ?? 0;

            onNavigate(href, { id, rowId: row.id, scrollTop, rowOffset: AXIS_HEIGHT + start - scrollTop, groupIndex });
          };

          return (
            <div
              key={row.id}
              role="listitem"
              aria-posinset={index + 1}
              aria-setsize={rows.length}
              onFocus={() => setFocusRow(row.id)}
              {...stylex.props(styles.grid(columns), styles.row(start, rowHeight))}
            >
              <RouteLink
                id={row.id}
                href={row.href}
                title={row.title}
                {...stylex.props(styles.rowLink, styles.focus)}
                onClick={(event) => follow(event, row)}
              >
                <span {...stylex.props(styles.title)}>{row.title}</span>
                <ChevronRight aria-hidden="true" size={14} {...stylex.props(styles.arrow)} />
              </RouteLink>
              <StreamTrack
                marks={row.marks}
                domain={displayedDomain}
                width={width}
                ticks={ticks.map((tick) => tick.x)}
                clock={clock}
                rowTitle={row.title}
                follow={follow}
                inspect={(kind, isActive) => inspect(kind, isActive, row)}
                restore={pending?.rowId === row.id && scrolledTo === pending ? pending : undefined}
                onRestored={() => setRestored(pending)}
              />
            </div>
          );
        })}
      </div>
      {endContent}
    </div>
  );
}
