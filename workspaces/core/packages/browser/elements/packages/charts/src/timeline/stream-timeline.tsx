import * as stylex from '@stylexjs/stylex';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRowWindow } from '../../../foundations/src/use-row-window.ts';
import type { NumericDomain } from '../plot/scale.ts';
import { STREAM_RULER_HEIGHT, StreamRuler, useStreamRuler } from './stream-ruler.tsx';
import type { StreamTimelineMark } from './stream-timeline-layout.ts';
import { streamStyles as styles } from './stream-timeline-styles.ts';
import { StreamTrack } from './stream-track.tsx';
import type { FollowStreamLink, StreamTimelinePosition } from './stream-track.tsx';
import { StreamZoomControls } from './stream-zoom-controls.tsx';
import { useStreamWindow } from './use-stream-window.ts';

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
  readonly focusTime?: number | undefined;
  readonly controlsHost?: HTMLElement | null | undefined;
  readonly locale: string;
  readonly timeZone: string;
  readonly status?: 'loading' | 'ready' | undefined;
  readonly onEndReached?: (() => void) | undefined;
  readonly endContent?: ReactNode;
  readonly onNavigate?: ((href: string, position: StreamTimelinePosition) => void) | undefined;
  readonly restorePosition?: StreamTimelinePosition | undefined;
};

type InspectionKind = 'pointer' | 'focus' | 'popup';
type Inspection = ReadonlyMap<InspectionKind, StreamTimelineRow>;
const ROW_HEIGHT = 46;
const COMPACT_HEADER_WIDTH = 560;
const KEYBOARD_ZOOM_FACTOR = 2;
const zoomKeys: ReadonlySet<string> = new Set(['+', '=', '-']);

const shell = stylex.create({
  viewport: (headerHeight: number) => ({
    overflowX: 'auto',
    overscrollBehaviorX: 'contain',
    scrollPaddingBlockStart: headerHeight,
  }),
  rail: (width: number) => ({ minWidth: '100%', width }),
  surface: (width: number) => ({ position: 'sticky', left: 0, width }),
  axis: (height: number) => ({ top: 0, height, zIndex: 1 }),
  actions: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end' },
});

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
  controlsHost,
  focusTime,
  onEndReached,
  endContent,
  onNavigate,
  restorePosition,
}: StreamTimelineProps): ReactNode {
  const viewport = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);

  const view = useStreamWindow({ viewport, data: domain, focusTime, restored: restorePosition?.timeWindow });

  const { window: displayedDomain, width } = view;
  const ruler = useStreamRuler({ domain: displayedDomain, width, locale, timeZone });
  const gridLines = useMemo(() => ruler.ticks.map((tick) => tick.x), [ruler]);
  const [focusRow, setFocusRow] = useState<string>();
  const [inspection, setInspection] = useState<Inspection>();
  const [scrolledTo, setScrolledTo] = useState<StreamTimelinePosition>();
  const [restored, setRestored] = useState<StreamTimelinePosition>();
  const pending = restorePosition === restored ? undefined : restorePosition;
  const rowHeight = ROW_HEIGHT;
  const focusIndex = rows.findIndex((row) => row.id === focusRow);
  const restoreIndex = pending === undefined ? -1 : rows.findIndex((row) => row.id === pending.rowId);

  const rowWindow = useRowWindow({
    isEnabled: true,
    viewport,
    count: rows.length,
    keyOf: (index) => rows[index]?.id ?? String(index),
    estimate: rowHeight,
    margin: STREAM_RULER_HEIGHT,
    keep: () => [focusIndex - 1, focusIndex, focusIndex + 1, restoreIndex],
    onEnd: status === 'ready' ? onEndReached : undefined,
  });

  useLayoutEffect(() => {
    if (pending === undefined || restoreIndex < 0) {
      return;
    }

    if (viewport.current === null || width === 0) {
      return;
    }

    viewport.current.scrollTop =
      pending.rowOffset === undefined
        ? pending.scrollTop
        : STREAM_RULER_HEIGHT + restoreIndex * rowHeight - pending.rowOffset;

    lastScrollTop.current = viewport.current.scrollTop;

    setScrolledTo(pending);
  }, [pending, restoreIndex, rowHeight, width, rows.length]);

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
    const lastVisible = Math.floor((scrollTop + root.clientHeight - STREAM_RULER_HEIGHT) / previous.rowHeight);
    const activeRow = inspection?.get('popup') ?? inspection?.get('pointer');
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

  const heldRows = Array.from(inspection?.values() ?? []).flatMap((previous) => {
    const current = rows.find((row) => row.id === previous.id);

    if (current === undefined) {
      return [];
    }

    if (current.marks === previous.marks) {
      return [current];
    }

    // Keep new neighbors from moving a focused target, but apply edits and withdrawals to every visible source.
    const priorIds = new Set(previous.marks.map((mark) => mark.id));

    return [{ ...current, marks: current.marks.filter((mark) => priorIds.has(mark.id)) }];
  });

  const clock = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone }),
    [locale, timeZone],
  );

  function inspect(kind: InspectionKind, isActive: boolean, row: StreamTimelineRow) {
    if (isActive) {
      view.hold();
    }

    setInspection((previous) => {
      const current = previous?.get(kind);

      if (isActive && current?.id === row.id) {
        return previous;
      }

      if (!isActive && current?.id !== row.id) {
        return previous;
      }

      const held = new Map(previous);

      if (isActive) {
        held.set(kind, row);
      } else {
        held.delete(kind);
      }

      return held.size > 0 ? held : undefined;
    });
  }

  const controls =
    status === 'ready' && rows.length > 0 ? (
      <StreamZoomControls
        isCompact={width < COMPACT_HEADER_WIDTH}
        span={view.span}
        onSpan={view.setSpan}
        onFit={view.fit}
        onLatest={view.hasLatest ? undefined : view.latest}
      />
    ) : null;

  return (
    <>
      {controlsHost === undefined
        ? controls !== null && <div {...stylex.props(shell.actions)}>{controls}</div>
        : controlsHost !== null && createPortal(controls, controlsHost)}
      <div
        ref={viewport}
        onScroll={(event) => {
          lastScrollTop.current = event.currentTarget.scrollTop;

          view.readScroll(event.currentTarget.scrollLeft);
        }}
        onKeyDown={(event) => {
          const modified = event.altKey || event.ctrlKey || event.metaKey;

          if (event.defaultPrevented || modified || event.nativeEvent.isComposing) {
            return;
          }

          if (zoomKeys.has(event.key)) {
            event.preventDefault();
            view.zoom(event.key === '-' ? KEYBOARD_ZOOM_FACTOR : 1 / KEYBOARD_ZOOM_FACTOR);
          }
        }}
        role="region"
        aria-label={label}
        tabIndex={0}
        aria-busy={status === 'loading'}
        {...stylex.props(styles.viewport, shell.viewport(STREAM_RULER_HEIGHT), styles.focus)}
      >
        <div ref={view.railElement} {...stylex.props(shell.rail(view.rail.width))}>
          <div {...stylex.props(styles.axis, shell.surface(width), shell.axis(STREAM_RULER_HEIGHT))}>
            {rows.length > 0 && <StreamRuler ruler={ruler} />}
          </div>
          <div {...stylex.props(shell.surface(width))}>
            {status === 'loading' && rows.length === 0 && (
              <>
                <div role="status" {...stylex.props(styles.state)}>
                  Loading streams…
                </div>
                {Array.from({ length: 6 }, (_, index) => (
                  <div aria-hidden="true" key={index} {...stylex.props(styles.body(rowHeight))}>
                    <span {...stylex.props(styles.placeholder)} />
                  </div>
                ))}
              </>
            )}
            {status === 'ready' && rows.length === 0 && (
              <div {...stylex.props(styles.state)}>No streams in this view.</div>
            )}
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

                  onNavigate(href, {
                    id,
                    rowId: row.id,
                    scrollTop,
                    rowOffset: STREAM_RULER_HEIGHT + start - scrollTop,
                    groupIndex,
                    timeWindow: displayedDomain,
                  });
                };

                return (
                  <div
                    key={row.id}
                    role="listitem"
                    aria-label={row.title}
                    aria-posinset={index + 1}
                    aria-setsize={rows.length}
                    onFocus={() => setFocusRow(row.id)}
                    {...stylex.props(styles.row(start, rowHeight))}
                  >
                    <StreamTrack
                      rowId={row.id}
                      rowHref={row.href}
                      onReveal={view.reveal}
                      marks={row.marks}
                      domain={displayedDomain}
                      width={width}
                      ticks={gridLines}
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
        </div>
      </div>
    </>
  );
}
