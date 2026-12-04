import * as stylex from '@stylexjs/stylex';
import { bindHold } from '@ui-sdk/core';
import type { HoldInput } from '@ui-sdk/core';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Button, RouteLink } from '../../../core/src/index.ts';
import { chartToneColors, chartToneOutlines } from '../../../foundations/src/chart-tones.ts';
import { Popover, Tooltip } from '../../../overlays/src/index.ts';
import type { NumericDomain } from '../plot/scale.ts';
import { layoutStreamMarks, STREAM_DIAMOND_SIZE_PX } from './stream-timeline-layout.ts';
import type { StreamTimelineMark } from './stream-timeline-layout.ts';
import { streamStyles as styles } from './stream-timeline-styles.ts';

export type StreamTimelinePosition = {
  readonly id: string;
  readonly rowId: string;
  readonly scrollTop: number;
  readonly rowOffset?: number | undefined;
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
  readonly follow: FollowStreamLink;
  readonly restore: StreamTimelinePosition | undefined;
  readonly onRestored: () => void;
  readonly inspect: (kind: 'pointer' | 'focus' | 'popup', isActive: boolean) => void;
};

type SourceProps = {
  readonly mark: StreamTimelineMark;
  readonly label: string;
  readonly index: number;
  readonly isFirst: boolean;
  readonly left: number;
  readonly width: number;
  readonly follow: FollowStreamLink;
};

const touchInputs: ReadonlySet<HoldInput> = new Set(['touch', 'pen']);

function StreamSource({ mark, label, index, isFirst, left, width, follow }: SourceProps): ReactNode {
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
          />
        }
      />
      <Tooltip.Popup>{label}</Tooltip.Popup>
    </Tooltip.Root>
  );
}

export function StreamTrack({
  marks,
  domain,
  width,
  ticks,
  clock,
  rowTitle,
  follow,
  restore,
  onRestored,
  inspect,
}: TrackProps): ReactNode {
  const groups = layoutStreamMarks({ marks, domain, widthPx: width });
  const [openGroup, setOpenGroup] = useState<number>();
  const track = useRef<HTMLDivElement>(null);
  const glyphs = new Map(groups.flatMap((group) => group.marks.map((placed) => [placed.mark.id, placed] as const)));
  const firstSolo = new Map<string, number>();
  const occurrences = new Map<string, number>();

  const groupKeys = groups.map((group) => {
    const members = JSON.stringify(group.marks.map(({ mark }) => mark.id).toSorted());
    const occurrence = occurrences.get(members) ?? 0;

    occurrences.set(members, occurrence + 1);

    return `${members}/${occurrence}`;
  });

  for (const [index, group] of groups.entries()) {
    const first = group.marks[0]?.mark;

    if (first !== undefined && group.marks.length === 1 && !firstSolo.has(first.id)) {
      firstSolo.set(first.id, index);
    }
  }

  function restorationGroup(position: StreamTimelinePosition): number {
    function matches(index: number): boolean {
      return groups[index]?.marks.some(({ mark }) => mark.id === position.id) === true;
    }

    return position.groupIndex !== undefined && matches(position.groupIndex)
      ? position.groupIndex
      : (firstSolo.get(position.id) ?? groups.findIndex((_, candidate) => matches(candidate)));
  }

  const restoreIndex = restore === undefined ? -1 : restorationGroup(restore);

  useLayoutEffect(() => {
    const group = groups[restoreIndex];

    if (group === undefined || group.marks.length > 1) {
      return;
    }

    const anchor = track.current?.querySelector<HTMLAnchorElement>(`a[data-hit="${restoreIndex}"]`);

    if (anchor instanceof HTMLAnchorElement) {
      anchor.focus({ preventScroll: true });
      onRestored();
    }
  });

  function when(mark: StreamTimelineMark): string {
    if (mark.end === undefined || mark.end <= mark.start) {
      return clock.format(mark.start);
    }

    return clock.formatRange(mark.start, mark.end);
  }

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
        <line x1={0} x2="100%" y1={22} y2={22} {...stylex.props(styles.gridLine)} />
        {Array.from(glyphs.values(), ({ mark, startPx, endPx }) => {
          const color = chartToneColors[mark.tone ?? 'series1'];
          const stroke = chartToneOutlines[mark.tone ?? 'series1'];

          if (mark.end !== undefined && mark.end > mark.start) {
            return (
              <g key={mark.id}>
                <rect
                  x={startPx}
                  y={17}
                  width={Math.max(1, endPx - startPx)}
                  height={10}
                  rx={3}
                  fill={color}
                  stroke={stroke}
                />
                {mark.end <= domain[1] && (
                  <line x1={endPx} x2={endPx} y1={15} y2={29} stroke={stroke} strokeWidth={3} />
                )}
              </g>
            );
          }

          const radius = STREAM_DIAMOND_SIZE_PX / 2;

          return (
            <path
              key={mark.id}
              d={`M ${startPx} ${22 - radius} l ${radius} ${radius} l -${radius} ${radius} l -${radius} -${radius} Z`}
              fill={color}
              stroke={stroke}
            />
          );
        })}
      </svg>
      {groups.map(({ hitStartPx, hitEndPx, marks: members }, index) => {
        const first = members[0]?.mark;

        if (first === undefined) {
          return null;
        }

        const hit = stylex.props(styles.hit(hitStartPx, hitEndPx - hitStartPx), styles.focus);

        if (members.length === 1) {
          const description = `${first.label} · ${when(first)}`;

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
            />
          );
        }

        return (
          <Popover.Root
            key={groupKeys[index]}
            open={restoreIndex === index || openGroup === index}
            onOpenChange={(open) => {
              setOpenGroup(open ? index : undefined);
              inspect('popup', open);
            }}
          >
            <Popover.Trigger
              render={<button type="button" {...hit} />}
              aria-label={`${members.length} sources in ${rowTitle}`}
            >
              <span {...stylex.props(styles.count)}>{members.length}</span>
            </Popover.Trigger>
            <Popover.Popup initialFocus={restore === undefined ? 'auto' : `[data-source="${CSS.escape(restore.id)}"]`}>
              <Popover.Title>{rowTitle}</Popover.Title>
              <ul {...stylex.props(styles.choices)}>
                {members.map(({ mark }) => (
                  <li key={mark.id}>
                    <RouteLink
                      {...stylex.props(styles.choice, styles.focus)}
                      data-source={mark.id}
                      id={firstSolo.has(mark.id) ? undefined : mark.id}
                      href={mark.href}
                      onFocus={() => {
                        if (restore?.id === mark.id) {
                          setOpenGroup(index);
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
