import * as stylex from '@stylexjs/stylex';
import {
  Waterfall as Spans,
  WaterfallBar,
  WaterfallCell,
  WaterfallColumnHeader,
  WaterfallHeaderRow,
  WaterfallRow,
  WaterfallRowHeader,
} from '@ui-sdk/react/waterfall';
import type { WaterfallProps as SpansProps } from '@ui-sdk/react/waterfall';
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useState } from 'react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';
import { Button, Row, Text } from '../../../core/src/index.ts';
import { chartToneColors, chartToneOutlines } from '../../../foundations/src/chart-tones.ts';
import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { conditions } from '../../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, shadows, spacing, typography } from '../../../foundations/src/tokens.stylex.ts';
import { hasUniqueIds } from '../chart-input.ts';
import { formatValue } from '../figure/figure-format.ts';
import type { ValueFormat } from '../figure/figure-format.ts';
import { FigureFrame, FigureInvalid } from '../figure/figure-frame.tsx';
import type { FigureProps } from '../figure/figure-props.ts';
import { continuousScale } from '../plot/scale.ts';
import type { ContinuousScale, NumericDomain } from '../plot/scale.ts';

/** A row's timing: two recorded endpoints, one recorded instant, or none. Nothing is drawn from a missing endpoint. */
export type WaterfallGeometry =
  | { readonly kind: 'interval'; readonly start: number; readonly end: number }
  | { readonly kind: 'point'; readonly at: number; readonly marker: 'filled' | 'hollow' | 'diamond' }
  | { readonly kind: 'unavailable' };

/** The hues a waterfall row takes: neutral, semantic positive/negative, or any numbered series hue. */
export type WaterfallTone = ChartTone;

/** Row height density: compact single-line APM rows or comfortable uniform two-line rows. */
export type WaterfallDensity = 'compact' | 'comfortable';

/** One timed row. Rows keep the supplied order and share one scale. */
export type WaterfallItem = {
  readonly id: string;
  /** Optional parent row id to indent nested child spans and enable branch collapse. */
  readonly parentId?: string | undefined;
  /** Optional explicit indentation level (0–6) when `parentId` is omitted. */
  readonly depth?: number | undefined;
  readonly label: string;
  readonly detail: string;
  readonly summary: string;
  /** Neutral when left out. */
  readonly tone?: WaterfallTone | undefined;
  readonly geometry: WaterfallGeometry;
  /** The id of the region this row updates when selected, exposed as `aria-controls`. */
  readonly controls?: string | undefined;
};

/** Why the selection wants to change: a press or Enter on a row, or a call such as an agent's step. */
export type WaterfallSelectDetails = Parameters<NonNullable<SpansProps['onValueChange']>>[1];

/** Props for a uniform-row timing waterfall supporting full series color-coding, tree nesting, and zoom sync. */
export type WaterfallProps = Pick<
  FigureProps,
  'title' | 'description' | 'report' | 'actions' | 'locale' | 'source' | 'transforms' | 'emptyLabel'
> & {
  readonly items: ReadonlyArray<WaterfallItem>;
  /** The full time domain every row shares, in the unit of `offsetFormat`. */
  readonly start: number;
  readonly end: number;
  /** Optional zoomed time window inside `[start, end]` to sync with a parent timeline. */
  readonly visibleRange?: NumericDomain | undefined;
  readonly rowLabel: string;
  readonly summaryLabel: string;
  /** Uniform row density. Defaults to `'comfortable'`. */
  readonly density?: WaterfallDensity | undefined;
  readonly selected?: string | null | undefined;
  /** The selected row, which takes focus, so an owner can return focus to it. */
  readonly selectedRef?: Ref<HTMLDivElement> | undefined;
  readonly onSelectedChange: (id: string, details: WaterfallSelectDetails) => void;
  /** Called when the reader clears selection via Escape or clicking the already-selected row. */
  readonly onClearSelection?: (() => void) | undefined;
  /** Optional row ids kept at full emphasis while non-matching rows recede. */
  readonly highlightedIds?: ReadonlyArray<string> | undefined;
  /** Called when the reader activates a row by double-clicking it. */
  readonly onActivate?: ((id: string) => void) | undefined;
  /** How a time from the start of the domain is written, with its unit. */
  readonly offsetFormat: ValueFormat;
};

const COMPACT_3COL = '@container (min-width:480px) and (max-width:680px)';
const NARROW_LAYOUT = '@container (max-width:479px)';
const POINT_RADIUS_PX = 5;
const MAX_DEPTH = 6;
const INDENT_STEP_PX = 16;
const TREE_GUIDE_OFFSET_PX = 8;
const TOGGLE_SIZE_PX = 16;
const ICON_SIZE_PX = 14;
const MIN_BAR_PERCENT = 0.5;
const TICKS = [0, 0.5, 1] as const;
const PERCENT = 100;
const BAR_Y = 2;
const BAR_HEIGHT = 14;
const BAR_RADIUS = 2;

const styles = stylex.create({
  frame: { minWidth: 0, fontFamily: typography.fontFamily, containerType: 'inline-size' },
  grid: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(180px, 280px) minmax(180px, 1fr) minmax(96px, 140px)',
      [COMPACT_3COL]: 'minmax(140px, 210px) minmax(140px, 1fr) minmax(84px, 112px)',
      [NARROW_LAYOUT]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'center',
    rowGap: { default: 0, [NARROW_LAYOUT]: spacing.xxs },
    columnGap: { default: spacing.md, [COMPACT_3COL]: spacing.sm, [NARROW_LAYOUT]: spacing.sm },
    width: '100%',
    boxSizing: 'border-box',
    paddingInline: spacing.sm,
  },
  head: {
    height: { default: controls.compactHeight, [NARROW_LAYOUT]: 'auto' },
    minHeight: controls.compactHeight,
    paddingBlock: { default: 0, [NARROW_LAYOUT]: spacing.xs },
    color: colors.muted,
    fontSize: typography.captionSize,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.line,
  },
  row: {
    'borderWidth': 0,
    'borderBottomWidth': 1,
    'borderBottomStyle': 'solid',
    'borderBottomColor': colors.line,
    'backgroundColor': colors.surface,
    'color': colors.ink,
    'fontFamily': typography.fontFamily,
    'textAlign': 'start',
    'cursor': 'pointer',
    'outlineStyle': 'none',
    ':hover': { backgroundColor: { [conditions.hoverPointer]: colors.canvas } },
    ':active': { backgroundColor: colors.line },
    ':focus-visible': {
      outlineColor: colors.focus,
      outlineStyle: 'solid',
      outlineWidth: controls.focusWidth,
      outlineOffset: -2,
    },
    ':last-child': { borderBottomWidth: 0 },
  },
  rowComfortable: {
    height: { default: 52, [NARROW_LAYOUT]: 'auto' },
    minHeight: 52,
    paddingBlock: { default: 0, [NARROW_LAYOUT]: spacing.xs },
  },
  rowCompact: {
    height: { default: 36, [NARROW_LAYOUT]: 'auto' },
    minHeight: 36,
    paddingBlock: { default: 0, [NARROW_LAYOUT]: spacing.xs },
  },
  active: { backgroundColor: colors.canvas, boxShadow: shadows.selection },
  receded: { opacity: 0.42 },
  cell: {
    'minWidth': 0,
    'outlineStyle': 'none',
    ':focus-visible': {
      outlineColor: colors.focus,
      outlineStyle: 'solid',
      outlineWidth: controls.focusWidth,
      outlineOffset: 2,
    },
  },
  rowHeaderCell: { height: '100%', display: 'flex', alignItems: 'stretch' },
  nameWrap: { display: 'flex', alignItems: 'center', minWidth: 0, width: '100%', height: '100%' },
  treeGutter: { display: 'inline-flex', alignItems: 'stretch', alignSelf: 'stretch', flexShrink: 0 },
  treeGuideSlot: { position: 'relative', width: INDENT_STEP_PX, flexShrink: 0 },
  treeGuideLine: {
    display: { default: 'block', [NARROW_LAYOUT]: 'none' },
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: TREE_GUIDE_OFFSET_PX,
    width: 1,
    backgroundColor: colors.line,
    pointerEvents: 'none',
  },
  nameContent: { display: 'flex', alignItems: 'center', gap: spacing.xs, minWidth: 0, flex: 1 },
  toggle: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'justifyContent': 'center',
    'width': TOGGLE_SIZE_PX,
    'height': TOGGLE_SIZE_PX,
    'flexShrink': 0,
    'padding': 0,
    'borderWidth': 0,
    'borderRadius': radii.sm,
    'backgroundColor': 'transparent',
    'color': colors.muted,
    'fontSize': typography.captionSize,
    'cursor': 'pointer',
    ':hover': { backgroundColor: { [conditions.hoverPointer]: colors.line }, color: colors.ink },
  },
  leafSlot: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: TOGGLE_SIZE_PX,
    height: TOGGLE_SIZE_PX,
    flexShrink: 0,
  },
  leafDot: (color: string) => ({
    display: 'inline-block',
    width: 6,
    height: 6,
    borderRadius: BAR_RADIUS,
    backgroundColor: color,
    flexShrink: 0,
  }),
  nameText: { minWidth: 0, flex: 1, display: 'grid', gap: spacing.xxs },
  labelLine: { display: 'flex', alignItems: 'baseline', gap: spacing.xs, minWidth: 0 },
  childCount: {
    color: colors.muted,
    fontSize: typography.captionSize,
    fontVariantNumeric: 'tabular-nums',
    flexShrink: 0,
  },
  truncate: { display: 'block', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' },
  plot: {
    minWidth: 0,
    marginInline: POINT_RADIUS_PX,
    gridColumn: { default: '2', [NARROW_LAYOUT]: '1 / -1' },
    gridRow: { default: 1, [NARROW_LAYOUT]: 2 },
  },
  axis: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  svg: { display: 'block', width: '100%', height: 18, overflow: 'visible' },
  guide: { stroke: colors.line },
  toned: (color: string) => ({ color }),
  filled: { fill: 'currentColor' },
  intervalBar: { strokeWidth: 1, vectorEffect: 'non-scaling-stroke' },
  hollow: { fill: colors.surface, stroke: 'currentColor', strokeWidth: 2 },
  summary: {
    minWidth: 0,
    gridColumn: { default: '3', [NARROW_LAYOUT]: '2' },
    gridRow: 1,
    textAlign: 'end',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
    fontVariantNumeric: 'tabular-nums',
  },
  empty: { margin: 0, padding: spacing.lg },
});

function countDescendants(parentId: string, childrenByParent: ReadonlyMap<string, ReadonlyArray<string>>): number {
  const visited = new Set<string>([parentId]);
  const stack = [...(childrenByParent.get(parentId) ?? [])];
  let count = 0;

  while (stack.length > 0) {
    const current = stack.pop();

    if (current !== undefined && !visited.has(current)) {
      visited.add(current);

      count += 1;

      for (const next of childrenByParent.get(current) ?? []) {
        stack.push(next);
      }
    }
  }

  return count;
}

/**
 * Recorded intervals and instants of many rows on one time scale, such as the steps of a request or an agent run. Every
 * row keeps a uniform fixed height with single-line ellipsis truncation, supports full series color-coding, optional
 * parent-child hierarchy, and synced zoom windows via `visibleRange`.
 */
export function Waterfall({
  items,
  start,
  end,
  visibleRange,
  rowLabel,
  summaryLabel,
  density = 'comfortable',
  emptyLabel = 'No timing records are available.',
  selected,
  selectedRef,
  onSelectedChange,
  onClearSelection,
  highlightedIds,
  onActivate,
  offsetFormat,
  ...figure
}: WaterfallProps): ReactNode {
  const { actions: callerActions, ...frame } = figure;
  const { title, locale } = frame;
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set());
  const problem = waterfallProblem({ items, start, end });

  if (problem !== undefined) {
    return <FigureInvalid {...frame} actions={callerActions} message={problem} />;
  }

  const rangeStart = visibleRange === undefined ? start : Math.max(start, Math.min(end, visibleRange[0]));
  const rangeEnd = visibleRange === undefined ? end : Math.max(rangeStart, Math.min(end, visibleRange[1]));
  const windowSpan = rangeEnd - rangeStart;
  const scale = continuousScale({ domain: [rangeStart, rangeEnd], range: [0, PERCENT] });
  const ticks = windowSpan > 0 ? TICKS : [0];
  const hasTiming = items.some((item) => item.geometry.kind !== 'unavailable');

  const itemById = new Map(items.map((item) => [item.id, item]));
  const childrenByParent = new Map<string, Array<string>>();

  for (const item of items) {
    if (item.parentId !== undefined && itemById.has(item.parentId)) {
      const list = childrenByParent.get(item.parentId);

      if (list === undefined) {
        childrenByParent.set(item.parentId, [item.id]);
      } else {
        list.push(item.id);
      }
    }
  }

  const parentIdsWithChildren = new Set(childrenByParent.keys());
  const hasHierarchy = parentIdsWithChildren.size > 0;
  const isAllCollapsed = hasHierarchy && [...parentIdsWithChildren].every((parentId) => collapsedIds.has(parentId));

  function resolveDepth(item: WaterfallItem): number {
    if (item.depth !== undefined) {
      return Math.max(0, Math.min(MAX_DEPTH, item.depth));
    }

    let depth = 0;
    let current = item.parentId;
    const seen = new Set<string>([item.id]);

    while (current !== undefined && !seen.has(current) && depth < MAX_DEPTH) {
      seen.add(current);

      const parent = itemById.get(current);

      if (parent === undefined) {
        break;
      }

      depth += 1;
      current = parent.parentId;
    }

    return depth;
  }

  function isHiddenByCollapse(item: WaterfallItem): boolean {
    let current = item.parentId;
    const seen = new Set<string>([item.id]);

    while (current !== undefined && !seen.has(current)) {
      if (collapsedIds.has(current)) {
        return true;
      }

      seen.add(current);

      current = itemById.get(current)?.parentId;
    }

    return false;
  }

  const visibleItems = items.filter((item) => !isHiddenByCollapse(item));
  const highlightSet = highlightedIds !== undefined && highlightedIds.length > 0 ? new Set(highlightedIds) : null;

  function offset(value: number): string {
    return formatValue({ value, locale, format: offsetFormat });
  }

  const timings = new Map(
    visibleItems.map((item) => [item.id, formatGeometry({ geometry: item.geometry, start, offset })]),
  );

  // The label starts with the row's name for typeahead and carries its exact values for an agent.
  const spans = visibleItems.map((item) => ({
    value: item.id,
    label: `${item.label} · ${item.detail} · ${item.summary} · ${timings.get(item.id)}`,
    ...spanTime(item.geometry),
  }));

  function toggleCollapse(id: string): void {
    setCollapsedIds((prev) => {
      const next = new Set(prev);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  }

  function handleRowKeyDownCapture({
    event,
    itemId,
    hasChildren,
    isCollapsed,
  }: {
    readonly event: KeyboardEvent<HTMLDivElement>;
    readonly itemId: string;
    readonly hasChildren: boolean;
    readonly isCollapsed: boolean;
  }): void {
    const hasSelection = selected !== null && selected !== undefined;

    if (event.key === 'Escape' && hasSelection && onClearSelection !== undefined) {
      event.preventDefault();
      onClearSelection();

      return;
    }

    if (!hasChildren) {
      return;
    }

    const isRowOrHeader =
      event.target === event.currentTarget ||
      (event.target instanceof Element && event.target.closest('[role="rowheader"]') !== null);

    if (!isRowOrHeader) {
      return;
    }

    if (event.key === 'ArrowLeft' && !isCollapsed) {
      event.preventDefault();
      toggleCollapse(itemId);
    } else if (event.key === 'ArrowRight' && isCollapsed) {
      event.preventDefault();
      toggleCollapse(itemId);
    }
  }

  const toggleAllButton = hasHierarchy ? (
    <Button
      variant="ghost"
      density="compact"
      onClick={() => setCollapsedIds(isAllCollapsed ? new Set() : new Set(parentIdsWithChildren))}
    >
      {isAllCollapsed ? (
        <ChevronsUpDown size={ICON_SIZE_PX} aria-hidden />
      ) : (
        <ChevronsDownUp size={ICON_SIZE_PX} aria-hidden />
      )}
      {isAllCollapsed ? 'Expand all' : 'Collapse all'}
    </Button>
  ) : null;

  const headerActions =
    toggleAllButton === null ? (
      callerActions
    ) : callerActions === undefined ? (
      toggleAllButton
    ) : (
      <Row>
        {toggleAllButton}
        {callerActions}
      </Row>
    );

  const isCompact = density === 'compact';

  const rows =
    visibleItems.length === 0 ? (
      <div role="group" aria-label={title} {...stylex.props(styles.frame)}>
        <p {...stylex.props(styles.empty)}>
          <Text tone="muted">{emptyLabel}</Text>
        </p>
      </div>
    ) : (
      <Spans
        items={spans}
        range={[rangeStart, rangeEnd]}
        value={selected ?? null}
        onValueChange={(id, details) => {
          if (id !== null) {
            onSelectedChange(id, details);
          }
        }}
        getBarLabel={(row) => timings.get(row.value) ?? ''}
        aria-label={title}
        {...stylex.props(styles.frame)}
      >
        <WaterfallHeaderRow {...stylex.props(styles.grid, styles.head)}>
          <WaterfallColumnHeader {...stylex.props(styles.cell)}>
            <Text variant="caption" tone="muted">
              {rowLabel}
            </Text>
          </WaterfallColumnHeader>
          <WaterfallColumnHeader aria-label="Timing" {...stylex.props(styles.plot, styles.axis)}>
            {hasTiming ? (
              ticks.map((tick) => <span key={tick}>{offset(rangeStart - start + windowSpan * tick)}</span>)
            ) : (
              <span>Timing unavailable</span>
            )}
          </WaterfallColumnHeader>
          <WaterfallColumnHeader {...stylex.props(styles.summary)}>
            <Text variant="caption" tone="muted">
              {summaryLabel}
            </Text>
          </WaterfallColumnHeader>
        </WaterfallHeaderRow>
        {visibleItems.map((item) => {
          const timing = timings.get(item.id);
          const isSelected = selected === item.id;
          const isReceded = highlightSet !== null && !highlightSet.has(item.id);
          const tone = item.tone ?? 'neutral';
          const toneColor = chartToneColors[tone];
          const depth = resolveDepth(item);
          const hasChildren = parentIdsWithChildren.has(item.id);
          const isCollapsed = collapsedIds.has(item.id);
          const hiddenChildCount = hasChildren && isCollapsed ? countDescendants(item.id, childrenByParent) : 0;

          return (
            <WaterfallRow
              key={item.id}
              value={item.id}
              ref={isSelected ? selectedRef : undefined}
              aria-controls={item.controls}
              onClick={(event) => {
                if (isSelected && onClearSelection !== undefined && event.detail < 2) {
                  onClearSelection();
                }
              }}
              onKeyDownCapture={(event) =>
                handleRowKeyDownCapture({ event, itemId: item.id, hasChildren, isCollapsed })
              }
              onDoubleClick={() => onActivate?.(item.id)}
              {...stylex.props(
                styles.grid,
                styles.row,
                isCompact ? styles.rowCompact : styles.rowComfortable,
                isSelected && styles.active,
                isReceded && styles.receded,
              )}
            >
              <WaterfallRowHeader {...stylex.props(styles.cell, styles.rowHeaderCell)}>
                <div {...stylex.props(styles.nameWrap)}>
                  {depth > 0 && (
                    <span aria-hidden {...stylex.props(styles.treeGutter)}>
                      {Array.from({ length: depth }, (_, level) => (
                        <span key={level} {...stylex.props(styles.treeGuideSlot)}>
                          <span {...stylex.props(styles.treeGuideLine)} />
                        </span>
                      ))}
                    </span>
                  )}
                  <div {...stylex.props(styles.nameContent)}>
                    {hasChildren ? (
                      <button
                        type="button"
                        aria-label={isCollapsed ? `Expand ${item.label}` : `Collapse ${item.label}`}
                        aria-expanded={!isCollapsed}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleCollapse(item.id);
                        }}
                        {...stylex.props(styles.toggle)}
                      >
                        {isCollapsed ? '▸' : '▾'}
                      </button>
                    ) : hasHierarchy ? (
                      <span aria-hidden {...stylex.props(styles.leafSlot)}>
                        <span {...stylex.props(styles.leafDot(toneColor))} />
                      </span>
                    ) : (
                      <span {...stylex.props(styles.leafDot(toneColor))} />
                    )}
                    <div {...stylex.props(styles.nameText)}>
                      <span {...stylex.props(styles.labelLine)}>
                        <span title={`${item.label} — ${item.detail}`} {...stylex.props(styles.truncate)}>
                          <Text>{item.label}</Text>
                        </span>
                        {hiddenChildCount > 0 && (
                          <span {...stylex.props(styles.childCount)}>{`(${hiddenChildCount})`}</span>
                        )}
                      </span>
                      {!isCompact && (
                        <span title={item.detail} {...stylex.props(styles.truncate)}>
                          <Text variant="caption" tone="muted">
                            {item.detail}
                          </Text>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </WaterfallRowHeader>
              <WaterfallBar title={timing} {...stylex.props(styles.plot, styles.cell, styles.toned(toneColor))}>
                {item.geometry.kind === 'unavailable' ? (
                  <Text variant="caption" tone="muted">
                    {timing}
                  </Text>
                ) : (
                  <svg aria-hidden {...stylex.props(styles.svg)}>
                    {ticks.map((tick) => (
                      <line
                        key={tick}
                        x1={`${tick * PERCENT}%`}
                        x2={`${tick * PERCENT}%`}
                        y1="0"
                        y2="18"
                        {...stylex.props(styles.guide)}
                      />
                    ))}
                    <WaterfallMark
                      geometry={item.geometry}
                      tone={tone}
                      scale={scale}
                      rangeStart={rangeStart}
                      rangeEnd={rangeEnd}
                    />
                  </svg>
                )}
              </WaterfallBar>
              <WaterfallCell title={timing} {...stylex.props(styles.summary, styles.cell)}>
                <Text variant="caption" tone="muted">
                  {item.summary}
                </Text>
              </WaterfallCell>
            </WaterfallRow>
          );
        })}
      </Spans>
    );

  return (
    <FigureFrame {...frame} actions={headerActions}>
      {rows}
    </FigureFrame>
  );
}

function waterfallProblem({ items, start, end }: Pick<WaterfallProps, 'items' | 'start' | 'end'>): string | undefined {
  const hasNonfiniteEndpoints = !Number.isFinite(start) || !Number.isFinite(end);

  if (hasNonfiniteEndpoints || !Number.isFinite(end - start) || end < start) {
    return 'The timing domain must have finite, ordered endpoints.';
  }

  if (!hasUniqueIds(items)) {
    return 'Timing records must have unique identifiers.';
  }

  for (const item of items) {
    const geometry = item.geometry;

    if (geometry.kind === 'interval') {
      if (!Number.isFinite(geometry.start) || !Number.isFinite(geometry.end) || geometry.end < geometry.start) {
        return 'Timing intervals must have finite, ordered endpoints.';
      }

      if (geometry.start < start || geometry.end > end) {
        return 'Timing intervals must fit inside the supplied domain.';
      }
    }

    if (geometry.kind === 'point') {
      const hasInvalidInstant = !Number.isFinite(geometry.at) || geometry.at < start || geometry.at > end;

      if (hasInvalidInstant) {
        return 'Timing points must be finite and fit inside the supplied domain.';
      }
    }
  }

  return undefined;
}

function WaterfallMark({
  geometry,
  tone,
  scale,
  rangeStart,
  rangeEnd,
}: {
  readonly geometry: WaterfallGeometry;
  readonly tone: WaterfallTone;
  readonly scale: ContinuousScale;
  readonly rangeStart: number;
  readonly rangeEnd: number;
}): ReactNode {
  switch (geometry.kind) {
    case 'unavailable':
      return null;
    case 'interval': {
      if (geometry.end < rangeStart || geometry.start > rangeEnd) {
        return null;
      }

      const clampedStart = Math.max(rangeStart, geometry.start);
      const clampedEnd = Math.min(rangeEnd, geometry.end);
      const x = scale.position(clampedStart);
      const rawWidth = scale.position(clampedEnd) - x;

      if (geometry.end === geometry.start) {
        return <circle cx={`${x}%`} cy={9} r={3} {...stylex.props(styles.filled)} />;
      }

      const width = Math.max(MIN_BAR_PERCENT, Math.min(PERCENT - x, rawWidth));

      return (
        <rect
          x={`${x}%`}
          y={BAR_Y}
          width={`${width}%`}
          height={BAR_HEIGHT}
          rx={BAR_RADIUS}
          fill={chartToneColors[tone]}
          stroke={chartToneOutlines[tone]}
          {...stylex.props(styles.intervalBar)}
        />
      );
    }
    case 'point': {
      if (geometry.at < rangeStart || geometry.at > rangeEnd) {
        return null;
      }

      const x = scale.position(geometry.at);

      switch (geometry.marker) {
        case 'filled':
          return <circle cx={`${x}%`} cy={9} r={3} {...stylex.props(styles.filled)} />;
        case 'hollow':
          return <circle cx={`${x}%`} cy={9} r={3.5} {...stylex.props(styles.hollow)} />;
        case 'diamond':
          return (
            <svg x={`${x}%`} y={9} width={1} height={1} overflow="visible">
              <path
                d={`M0 -${POINT_RADIUS_PX} ${POINT_RADIUS_PX} 0 0 ${POINT_RADIUS_PX} -${POINT_RADIUS_PX} 0Z`}
                {...stylex.props(styles.filled)}
              />
            </svg>
          );
      }
    }
  }
}

/**
 * The start and duration the SDK takes for every span. A point lasts no time. A row without timing has no number to
 * give, so it gets none: its text and its mark come from the geometry and never from a made-up endpoint.
 */
function spanTime(geometry: WaterfallGeometry): { readonly start: number; readonly duration: number } {
  switch (geometry.kind) {
    case 'interval':
      return { start: geometry.start, duration: geometry.end - geometry.start };
    case 'point':
      return { start: geometry.at, duration: 0 };
    case 'unavailable':
      return { start: Number.NaN, duration: Number.NaN };
  }
}

function formatGeometry({
  geometry,
  start,
  offset,
}: Pick<WaterfallProps, 'start'> & {
  readonly geometry: WaterfallGeometry;
  readonly offset: (value: number) => string;
}): string {
  switch (geometry.kind) {
    case 'interval':
      return `Start ${offset(geometry.start - start)}, end ${offset(geometry.end - start)}, duration ${offset(geometry.end - geometry.start)}`;
    case 'point':
      return `At ${offset(geometry.at - start)}`;
    case 'unavailable':
      return 'Timing unavailable';
  }
}
