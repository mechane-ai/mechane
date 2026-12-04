import * as stylex from '@stylexjs/stylex';
import { bindHold } from '@ui-sdk/core';
import type { HoldInput } from '@ui-sdk/core';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Button, RouteLink } from '../../../core/src/index.ts';
import { chartToneColors, chartToneOutlines } from '../../../foundations/src/chart-tones.ts';
import { Popover, Tooltip } from '../../../overlays/src/index.ts';
import type { NumericDomain } from '../plot/scale.ts';
import { layoutStreamMarks } from './stream-timeline-layout.ts';
import type { StreamTimelineMark, StreamTimelineSource } from './stream-timeline-layout.ts';
import { streamStyles as styles } from './stream-timeline-styles.ts';

export type StreamTimelinePosition = {
  readonly id: string;
  readonly rowId: string;
  readonly scrollTop: number;
  readonly rowOffset?: number | undefined;
  readonly timeWindow?: NumericDomain | undefined;
  readonly groupIndex?: number | undefined;
};

export type FollowStreamLink = (
  event: MouseEvent<HTMLAnchorElement>,
  source: { readonly id: string; readonly href: string },
  groupIndex?: number,
) => void;

type TrackProps = {
  readonly marks: ReadonlyArray<StreamTimelineMark>;
  readonly domain: NumericDomain;
  readonly width: number;
  readonly ticks: ReadonlyArray<number>;
  readonly clock: Intl.DateTimeFormat;
  readonly rowTitle: string;
  readonly rowHref: string;
  readonly rowId: string;
  readonly onReveal?: ((timestamp: number) => void) | undefined;
  readonly follow: FollowStreamLink;
  readonly restore: StreamTimelinePosition | undefined;
  readonly onRestored: () => void;
  readonly inspect: (kind: 'pointer' | 'focus' | 'popup', isActive: boolean) => void;
};

type SourceProps = {
  readonly mark: StreamTimelineSource;
  readonly children: ReactNode;
  readonly label: string;
  readonly index: number;
  readonly isFirst: boolean;
  readonly left: number;
  readonly width: number;
  readonly follow: FollowStreamLink;
};

const touchInputs: ReadonlySet<HoldInput> = new Set(['touch', 'pen']);

function StreamSource({ mark, children, label, index, isFirst, left, width, follow }: SourceProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  const hold = useCallback((element: HTMLAnchorElement | null) => {
    if (element === null) {
      return;
    }

    return bindHold(element, {
      keys: [],
      onPress: ({ input }) => touchInputs.has(input),
      onHold: () => {
        element.focus({ preventScroll: true });
        setOpen(true);
      },
    });
  }, []);

  return (
    <Tooltip.Root open={isOpen} onOpenChange={setOpen}>
      <Tooltip.Trigger
        render={
          <RouteLink
            {...stylex.props(styles.hit(left, width), styles.focus)}
            ref={hold}
            data-hit={index}
            id={isFirst ? mark.id : undefined}
            href={mark.href}
            aria-label={label}
            onClick={(event) => follow(event, mark, index)}
          >
            {children}
          </RouteLink>
        }
      />
      <Tooltip.Popup>{label}</Tooltip.Popup>
    </Tooltip.Root>
  );
}

function focusRestoredChoice(element: HTMLAnchorElement | null): void {
  element?.focus({ preventScroll: true });
}

export function StreamTrack({
  marks,
  domain,
  width,
  ticks,
  clock,
  rowTitle,
  rowHref,
  rowId,
  onReveal,
  follow,
  restore,
  onRestored,
  inspect,
}: TrackProps): ReactNode {
  const { glyphs, groups, nearest } = useMemo(
    () => layoutStreamMarks({ marks, domain, widthPx: width, rowTitle }),
    [marks, domain, width, rowTitle],
  );

  const [openGroup, setOpenGroup] = useState<string>();
  const track = useRef<HTMLDivElement>(null);
  const revealFocus = useRef<string | undefined>(undefined);
  const firstSolo = new Map<string, number>();
  const occurrences = new Map<string, number>();

  const groupKeys = groups.map((group) => {
    const members = JSON.stringify(group.sources.map((source) => source.id).toSorted());
    const occurrence = occurrences.get(members) ?? 0;

    occurrences.set(members, occurrence + 1);

    return `${members}/${occurrence}`;
  });

  for (const [index, group] of groups.entries()) {
    const first = group.sources[0];

    if (first !== undefined && group.sources.length === 1 && !firstSolo.has(first.id)) {
      firstSolo.set(first.id, index);
    }
  }

  function restorationGroup(id: string, preferred?: number): number {
    function matches(index: number): boolean {
      return groups[index]?.sources.some((source) => source.id === id) === true;
    }

    return preferred !== undefined && matches(preferred)
      ? preferred
      : (firstSolo.get(id) ?? groups.findIndex((_, candidate) => matches(candidate)));
  }

  const restoreIndex = restore === undefined ? -1 : restorationGroup(restore.id, restore.groupIndex);

  useLayoutEffect(() => {
    if (revealFocus.current !== undefined) {
      const index = restorationGroup(revealFocus.current);
      const target = track.current?.querySelector<HTMLElement>(`[data-hit="${index}"]`);

      if (target instanceof HTMLElement) {
        revealFocus.current = undefined;

        target.focus({ preventScroll: true });
      }
    }

    const group = groups[restoreIndex];

    if (restore?.id === rowId) {
      const origin = track.current?.querySelector<HTMLAnchorElement>('a[data-row-source]');

      if (origin instanceof HTMLElement) {
        origin.focus({ preventScroll: true });
        onRestored();
      }

      return;
    }

    if (group === undefined || group.sources.length > 1) {
      return;
    }

    const anchor = track.current?.querySelector<HTMLAnchorElement>(`a[data-hit="${restoreIndex}"]`);

    if (anchor instanceof HTMLAnchorElement) {
      anchor.focus({ preventScroll: true });
      onRestored();
    }
  });

  function when(mark: StreamTimelineSource): string {
    if (mark.end === undefined || mark.end <= mark.start) {
      return clock.format(mark.start);
    }

    return clock.formatRange(mark.start, mark.end);
  }

  const isOffscreen = groups.length === 0 && width > 0;

  return (
    <div
      ref={track}
      {...stylex.props(styles.track)}
      onPointerOver={(event) => {
        if (
          event.pointerType !== 'touch' &&
          event.target instanceof Element &&
          event.target.closest('a,button') !== null
        ) {
          inspect('pointer', true);
        }
      }}
      onPointerOut={(event) => {
        if (
          !(event.relatedTarget instanceof Element) ||
          track.current?.contains(event.relatedTarget) !== true ||
          event.relatedTarget.closest('a,button') === null
        ) {
          inspect('pointer', false);
        }
      }}
      onFocus={() => inspect('focus', true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          inspect('focus', false);
        }
      }}
    >
      <svg aria-hidden="true" {...stylex.props(styles.drawing)}>
        {ticks.map((x) => (
          <line key={x} x1={x} x2={x} y1={0} y2={44} {...stylex.props(styles.gridLine)} />
        ))}
        {glyphs.map(({ mark, left, right }) => {
          const tone = mark.tone ?? 'series1';
          const color = chartToneColors[tone];
          const stroke = chartToneOutlines[tone];

          if (mark.end !== undefined && mark.end > mark.start) {
            return (
              <g key={mark.id}>
                <rect
                  x={left}
                  y={9}
                  width={Math.max(1, right - left)}
                  height={26}
                  rx={4}
                  fill={color}
                  fillOpacity={0.19}
                />
                {mark.startSource !== undefined && mark.start >= domain[0] && (
                  <circle cx={left} cy={22} r={4} fill={stroke} />
                )}
                {mark.end <= domain[1] && <circle cx={right} cy={22} r={4} fill={color} stroke={stroke} />}
              </g>
            );
          }

          return <circle key={mark.id} cx={left} cy={22} r={4} fill={color} stroke={stroke} />;
        })}
      </svg>
      {isOffscreen &&
        (nearest !== undefined && onReveal !== undefined ? (
          <button
            type="button"
            {...stylex.props(styles.offscreen, styles.focus, nearest.timestamp > domain[1] && styles.atEnd)}
            aria-label={`Show ${rowTitle} in the timeline`}
            onClick={() => {
              revealFocus.current = nearest.id;

              onReveal(nearest.timestamp);
            }}
          >
            <span {...stylex.props(styles.singleLine)}>{rowTitle}</span>
            <span aria-hidden="true">{nearest.timestamp > domain[1] ? '→' : '←'}</span>
          </button>
        ) : (
          <RouteLink
            id={rowId}
            data-row-source=""
            href={rowHref}
            {...stylex.props(styles.offscreen, styles.focus)}
            onClick={(event) => follow(event, { id: rowId, href: rowHref })}
          >
            {rowTitle}
          </RouteLink>
        ))}
      {groups.map(({ left: hitStartPx, right: hitEndPx, sources: members, caption, center }, index) => {
        const first = members[0];

        if (first === undefined) {
          return null;
        }

        const hit = stylex.props(styles.hit(hitStartPx, hitEndPx - hitStartPx), styles.focus);

        const key = groupKeys[index];

        const title = caption !== undefined && (
          <span
            aria-hidden="true"
            {...stylex.props(
              styles.caption(caption.left - hitStartPx, caption.right - caption.left),
              caption.isLeading && styles.leadingCaption,
            )}
          >
            {caption.text}
          </span>
        );

        if (members.length === 1) {
          const description = [rowTitle, first.label, when(first)]
            .filter((part, partIndex, parts) => parts.indexOf(part) === partIndex)
            .join(' · ');

          return (
            <StreamSource
              key={groupKeys[index]}
              mark={first}
              label={description}
              index={index}
              isFirst={firstSolo.get(first.id) === index}
              left={hitStartPx}
              width={hitEndPx - hitStartPx}
              follow={follow}
            >
              {title}
            </StreamSource>
          );
        }

        return (
          <Popover.Root
            key={groupKeys[index]}
            open={restoreIndex === index || openGroup === key}
            onOpenChange={(open) => {
              setOpenGroup(open ? key : undefined);
              inspect('popup', open);
            }}
          >
            <Popover.Trigger
              render={<button type="button" data-hit={index} {...hit} />}
              aria-label={`${members.length} sources in ${rowTitle}`}
            >
              {title}
              <span aria-hidden="true" {...stylex.props(styles.count(center - hitStartPx))}>
                {members.length}
              </span>
            </Popover.Trigger>
            <Popover.Popup initialFocus={restore === undefined ? 'auto' : `[data-source="${CSS.escape(restore.id)}"]`}>
              <Popover.Title>{rowTitle}</Popover.Title>
              <ul {...stylex.props(styles.choices)}>
                {members.map((mark) => (
                  <li key={mark.id}>
                    <RouteLink
                      {...stylex.props(styles.choice, styles.focus)}
                      ref={restoreIndex === index && restore?.id === mark.id ? focusRestoredChoice : undefined}
                      data-source={mark.id}
                      id={firstSolo.has(mark.id) ? undefined : mark.id}
                      href={mark.href}
                      onFocus={() => {
                        if (restore?.id === mark.id) {
                          setOpenGroup(key);
                          onRestored();
                        }
                      }}
                      onClick={(event) => follow(event, mark, index)}
                    >
                      <span>{mark.label}</span>
                      <span {...stylex.props(styles.when)}>{when(mark)}</span>
                    </RouteLink>
                  </li>
                ))}
              </ul>
              <Popover.Close render={<Button />}>Close</Popover.Close>
            </Popover.Popup>
          </Popover.Root>
        );
      })}
    </div>
  );
}
