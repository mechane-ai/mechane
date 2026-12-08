import * as stylex from '@stylexjs/stylex';
import { useId } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { RouteLink } from '../../../core/src/index.ts';
import { Skeleton } from '../../../feedback/src/skeleton.tsx';
import { chartToneColors } from '../../../foundations/src/chart-tones.ts';
import { conditions } from '../../../foundations/src/constants.stylex.ts';
import { colors, controls, motion, radii, spacing, typography } from '../../../foundations/src/tokens.stylex.ts';
import { ChartData } from '../chart-data.tsx';
import { ChartReadout } from '../chart-frame.tsx';
import { useLinkedInspection } from '../chart-link.tsx';
import { chartStyles } from '../chart-theme.ts';
import { Chart, ChartMark, ChartPlot, inspectedLabel, plotLabel } from '../chart.tsx';
import type { ChartSelectDetails } from '../chart.tsx';
import { FigureEmpty, FigureFrame, FigureInvalid, FigureLoading } from '../figure/figure-frame.tsx';
import type { FigureFrameInput, FigureProps, FigureSelectionProps } from '../figure/figure-props.ts';
import { useTones } from '../figure/tone-scope.tsx';
import { usePlotWidth } from '../plot-width.ts';
import { plotHeights } from '../plot/plot-layout.ts';
import type { PlotHeight } from '../plot/plot-layout.ts';
import { layoutPipeline, PIPELINE_STAGE_WIDTH_PX, pipelineLineage, validatePipeline } from './pipeline-layout.ts';
import type {
  PipelineEdge,
  PipelineGroup,
  PipelineMetric,
  PipelineStage,
  PlacedPipelineEdge,
  PlacedPipelineStage,
} from './pipeline-layout.ts';

export { pipelineLimits } from './pipeline-layout.ts';
export type { PipelineEdge, PipelineGroup, PipelineMetric, PipelineStage } from './pipeline-layout.ts';

/** Props for `PipelineDiagram`, a left-to-right stage and lineage graph with automatic topological layout. */
export type PipelineDiagramProps = FigureProps &
  FigureSelectionProps & {
    readonly stages: ReadonlyArray<PipelineStage>;
    readonly edges: ReadonlyArray<PipelineEdge>;
    /** Optional named containers drawn around stages referencing their `id`. Absent draws no group boxes. */
    readonly groups?: ReadonlyArray<PipelineGroup> | undefined;
    /** Called on unmodified click or keyboard activation of a linked stage. Absent lets the browser follow `href`. */
    readonly onNavigate?: ((stage: PipelineStage) => void) | undefined;
  };

/** Props for `PipelineDiagramPlaceholder`, a zero-CLS skeleton matching `FigureFrame` height during initial loads. */
export type PipelineDiagramPlaceholderProps = Omit<FigureFrameInput, 'title' | 'locale' | 'status'> & {
  /** Absent defaults to `"Loading pipeline"`. */
  readonly title?: string | undefined;
  /** Absent defaults to `"en-US"`. */
  readonly locale?: string | undefined;
  /** Matches the loaded diagram's named plot height: `compact` (160px), `regular` (260px), or `tall` (380px). */
  readonly height?: PlotHeight | undefined;
  /** Number of skeleton stage columns suggested inside the loading frame. Absent defaults to 3. */
  readonly columns?: number | undefined;
};

const VIEWPORT_BORDER_PX = 2;
const PLACEHOLDER_COLUMNS_MIN = 1;
const PLACEHOLDER_COLUMNS_MAX = 5;
const PLACEHOLDER_COLUMNS_DEFAULT = 3;
const PLACEHOLDER_CARD_COMPACT_PX = 56;
const PLACEHOLDER_CARD_REGULAR_PX = 72;
const EDGE_LABEL_CHARACTERS_MAX = 16;

const metricToneColors: Readonly<Record<NonNullable<PipelineMetric['tone']>, string>> = {
  neutral: colors.ink,
  positive: colors.accent,
  warning: colors.warning,
  negative: colors.danger,
};

const styles = stylex.create({
  measure: { minWidth: 0, contain: 'inline-size' },
  viewport: {
    'overflowX': 'auto',
    'overflowY': 'hidden',
    'minWidth': 0,
    'marginBlock': spacing.md,
    'outlineStyle': 'none',
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderColor': colors.line,
    'borderRadius': radii.md,
    'backgroundColor': colors.surface,
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineColor: colors.focus,
      outlineStyle: 'solid',
      outlineOffset: -2,
    },
  },
  canvas: (width: number, height: number) => ({ position: 'relative', width, height }),
  svg: { position: 'absolute', inset: 0, display: 'block', pointerEvents: 'none' },
  transition: {
    transitionProperty: 'opacity',
    transitionDuration: { 'default': motion.duration, '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: motion.easing,
  },
  group: { fill: colors.canvas, stroke: colors.line, strokeWidth: 1 },
  groupAccent: (color: string) => ({ stroke: color, strokeWidth: 2 }),
  groupLabel: {
    fill: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    fontWeight: typography.mediumWeight,
  },
  groupSubtitle: {
    fill: colors.faint,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    fontWeight: typography.regularWeight,
  },
  groupDim: { opacity: 0.45 },
  edge: (color: string, strokeWidth: number) => ({ fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round' }),
  edgeDashed: { strokeDasharray: '5 4' },
  edgeLabelBox: { fill: colors.surface, stroke: colors.line, strokeWidth: 1 },
  edgeLabelBoxLit: { stroke: colors.faint },
  edgeLabelText: {
    fill: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    fontWeight: typography.regularWeight,
  },
  edgeLabelTextLit: { fill: colors.ink, fontWeight: typography.mediumWeight },
  arrow: (color: string) => ({ fill: color }),
  dim: { opacity: 0.32 },
  stage: {
    'position': 'absolute',
    'display': 'flex',
    'flexDirection': 'column',
    'justifyContent': 'center',
    'boxSizing': 'border-box',
    'paddingInline': spacing.md,
    'paddingBlock': spacing.sm,
    'gap': spacing.xxs,
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderTopColor': colors.line,
    'borderRightColor': colors.line,
    'borderBottomColor': colors.line,
    'borderLeftWidth': 3,
    'borderRadius': radii.sm,
    'backgroundColor': colors.surface,
    'color': colors.ink,
    'textAlign': 'start',
    'textDecoration': 'none',
    'fontFamily': typography.fontFamily,
    'fontWeight': typography.regularWeight,
    'cursor': 'pointer',
    'outlineStyle': 'none',
    ':hover': {
      borderTopColor: { [conditions.hoverPointer]: colors.ink },
      borderRightColor: { [conditions.hoverPointer]: colors.ink },
      borderBottomColor: { [conditions.hoverPointer]: colors.ink },
    },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineColor: colors.focus,
      outlineStyle: 'solid',
      outlineOffset: -2,
    },
  },
  stagePosition: (left: number, top: number) => ({ left, top }),
  stageSize: (width: number, height: number) => ({ width, height }),
  stageTone: (color: string) => ({ borderLeftColor: color }),
  stageInspected: { borderTopColor: colors.ink, borderRightColor: colors.ink, borderBottomColor: colors.ink },
  stageSelected: {
    outlineWidth: controls.focusWidth,
    outlineColor: colors.focus,
    outlineStyle: 'solid',
    outlineOffset: -2,
  },
  stageLabel: {
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.mediumWeight,
    color: colors.ink,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  stageSubtitle: {
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    color: colors.muted,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  metricsRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: spacing.sm,
    marginTop: spacing.xs,
    minWidth: 0,
    overflow: 'hidden',
  },
  metric: {
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: spacing.xs,
    minWidth: 0,
    whiteSpace: 'nowrap',
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  metricValue: (color: string) => ({ color, fontWeight: typography.mediumWeight, fontVariantNumeric: 'tabular-nums' }),
  metricLabel: { color: colors.muted },
  placeholderViewport: (height: number) => ({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    height,
    marginBlock: spacing.md,
    paddingInline: spacing.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.line,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  }),
  placeholderColumns: { display: 'flex', alignItems: 'center', gap: spacing.md, maxWidth: '100%', overflow: 'hidden' },
  placeholderColumn: { display: 'flex', flexDirection: 'column', gap: spacing.md, flexShrink: 0 },
  placeholderConnector: { width: spacing.xl, height: 1, flexShrink: 0, backgroundColor: colors.line },
});

function truncateEdgeLabel(label: string): string {
  return label.length > EDGE_LABEL_CHARACTERS_MAX ? `${label.slice(0, EDGE_LABEL_CHARACTERS_MAX - 1)}…` : label;
}

function formatStageSummary(stage: PipelineStage, groupLabel: string | undefined): string {
  const headline = [stage.label, stage.subtitle].filter((part) => part !== undefined && part.length > 0).join(' — ');
  const scoped = groupLabel === undefined ? headline : `${headline} (${groupLabel})`;

  if (stage.metrics === undefined || stage.metrics.length === 0) {
    return scoped;
  }

  const metricText = stage.metrics.map((metric) => `${metric.label} ${metric.value}`).join(', ');

  return `${scoped}: ${metricText}`;
}

function isUnmodifiedPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  if (event.defaultPrevented || event.button !== 0) {
    return false;
  }

  const hasCommand = event.metaKey || event.ctrlKey;
  const hasAlternate = event.altKey || event.shiftKey;

  return !hasCommand && !hasAlternate;
}

function edgeStrokeColor({
  edge,
  isLit,
  isHighlighting,
}: {
  readonly edge: PipelineEdge;
  readonly isLit: boolean;
  readonly isHighlighting: boolean;
}): string {
  if (edge.tone !== undefined) {
    return chartToneColors[edge.tone];
  }

  return isHighlighting && isLit ? colors.ink : colors.faint;
}

function StageCardContent({ stage }: { readonly stage: PipelineStage }): ReactNode {
  const metrics = stage.metrics ?? [];

  return (
    <>
      <span {...stylex.props(styles.stageLabel)}>{stage.label}</span>
      {stage.subtitle !== undefined && stage.subtitle.length > 0 && (
        <span {...stylex.props(styles.stageSubtitle)}>{stage.subtitle}</span>
      )}
      {metrics.length > 0 && (
        <span {...stylex.props(styles.metricsRow)}>
          {metrics.map((metric) => (
            <span key={`${metric.label}:${metric.value}`} {...stylex.props(styles.metric)}>
              <span {...stylex.props(styles.metricValue(metricToneColors[metric.tone ?? 'neutral']))}>
                {metric.value}
              </span>
              <span {...stylex.props(styles.metricLabel)}>{metric.label}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
}

function PipelineEdgeSvg({
  placed,
  isLit,
  isHighlighting,
  markerUrl,
}: {
  readonly placed: PlacedPipelineEdge;
  readonly isLit: boolean;
  readonly isHighlighting: boolean;
  readonly markerUrl: string;
}): ReactNode {
  const stroke = edgeStrokeColor({ edge: placed.edge, isLit, isHighlighting });
  const strokeWidth = isHighlighting && isLit ? 2 : 1.5;
  const isDimmed = isHighlighting && !isLit;

  const title =
    placed.edge.label === undefined
      ? `${placed.source.stage.label} → ${placed.target.stage.label}`
      : `${placed.source.stage.label} → ${placed.target.stage.label}: ${placed.edge.label}`;

  return (
    <g {...stylex.props(styles.transition, isDimmed && styles.dim)}>
      <path
        d={placed.path}
        markerEnd={`url(#${markerUrl})`}
        {...stylex.props(styles.edge(stroke, strokeWidth), placed.edge.isDashed === true && styles.edgeDashed)}
      >
        <title>{title}</title>
      </path>
      {placed.labelBox !== undefined && (
        <g>
          <rect
            x={placed.labelBox.x}
            y={placed.labelBox.y}
            width={placed.labelBox.width}
            height={placed.labelBox.height}
            rx={4}
            {...stylex.props(styles.edgeLabelBox, isHighlighting && isLit && styles.edgeLabelBoxLit)}
          />
          <text
            x={placed.labelBox.x + placed.labelBox.width / 2}
            y={placed.labelBox.y + placed.labelBox.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            {...stylex.props(styles.edgeLabelText, isHighlighting && isLit && styles.edgeLabelTextLit)}
          >
            {truncateEdgeLabel(placed.labelBox.text)}
          </text>
        </g>
      )}
    </g>
  );
}

/**
 * A zero-CLS loading placeholder for `PipelineDiagram`. Reserves the exact `FigureFrame` height and suggests stage
 * columns with neutral skeleton cards while data is pending.
 */
export function PipelineDiagramPlaceholder({
  title = 'Loading pipeline',
  locale = 'en-US',
  height = 'regular',
  columns = PLACEHOLDER_COLUMNS_DEFAULT,
  ...frame
}: PipelineDiagramPlaceholderProps): ReactNode {
  const columnCount = Math.max(PLACEHOLDER_COLUMNS_MIN, Math.min(PLACEHOLDER_COLUMNS_MAX, Math.round(columns)));
  const rowsPerColumn = height === 'compact' ? 1 : height === 'tall' ? 3 : 2;
  const cardHeight = height === 'compact' ? PLACEHOLDER_CARD_COMPACT_PX : PLACEHOLDER_CARD_REGULAR_PX;

  return (
    <div aria-hidden inert>
      <FigureFrame {...frame} title={title} locale={locale} status="loading">
        <div {...stylex.props(styles.placeholderViewport(plotHeights[height]))}>
          <div {...stylex.props(styles.placeholderColumns)}>
            {Array.from({ length: columnCount }, (_column, columnIndex) => (
              <div key={columnIndex} {...stylex.props(styles.placeholderColumns)}>
                {columnIndex > 0 && <div {...stylex.props(styles.placeholderConnector)} />}
                <div {...stylex.props(styles.placeholderColumn)}>
                  {Array.from({ length: rowsPerColumn }, (_row, rowIndex) => (
                    <Skeleton key={rowIndex} width={PIPELINE_STAGE_WIDTH_PX} height={cardHeight} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </FigureFrame>
    </div>
  );
}

/**
 * Left-to-right pipeline diagram with automatic topological layout, auto-bounded group boxes, clickable stage cards,
 * and upstream/downstream lineage highlighting on hover, keyboard focus, or selection. Use `FlowDiagram` when edges
 * carry conserved numeric amounts, and `RelationGraph` when the application supplies exact node coordinates.
 */
export function PipelineDiagram(props: PipelineDiagramProps): ReactNode {
  const { stages, edges, groups = [], selected, onSelectedChange, onNavigate, ...figure } = props;
  const { emptyLabel = 'No pipeline stages.', ...frame } = figure;
  const { title } = frame;
  const tones = useTones();
  const linked = useLinkedInspection();
  const size = usePlotWidth();
  const readoutId = useId();
  const markerPrefix = useId();

  if (frame.status === 'loading') {
    return <FigureLoading {...frame} height="regular" />;
  }

  const issue = validatePipeline({ stages, edges, groups });

  if (issue !== undefined) {
    return <FigureInvalid {...frame} message={issue} />;
  }

  const groupById = new Map(groups.map((group) => [group.id, group]));
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));

  const layout = layoutPipeline({
    stages,
    edges,
    groups,
    plotWidth: Math.max(0, size.width - VIEWPORT_BORDER_PX),
    toneOf: (stage, index) => {
      const groupTone = stage.groupId === undefined ? undefined : groupById.get(stage.groupId)?.tone;

      return tones({ id: stage.id, tone: stage.tone ?? groupTone, index });
    },
  });

  const placedStageById = new Map(layout.stages.map((placed) => [placed.stage.id, placed]));

  const items = layout.stages.map((placed) => ({
    id: placed.stage.id,
    label: formatStageSummary(
      placed.stage,
      placed.stage.groupId === undefined ? undefined : groupById.get(placed.stage.groupId)?.label,
    ),
  }));

  const handleSelect =
    onSelectedChange !== undefined || onNavigate !== undefined
      ? (id: string, details: ChartSelectDetails): void => {
          onSelectedChange?.(id, details);

          if (details.event instanceof KeyboardEvent && onNavigate !== undefined) {
            const target = stageById.get(id);

            if (target !== undefined && target.href !== undefined) {
              onNavigate(target);
            }
          }
        }
      : undefined;

  const hasStages = stages.length > 0;

  return (
    <Chart
      {...linked}
      items={items}
      place={(id) => {
        const placed = placedStageById.get(id);

        return placed === undefined
          ? undefined
          : { left: placed.x, top: placed.y, right: placed.x + placed.width, bottom: placed.y + placed.height };
      }}
      selected={selected ?? null}
      onSelect={handleSelect}
      render={(figureProps, { inspected, cursor }) => {
        const activeStageId = inspected ?? selected ?? null;
        const isHighlighting = activeStageId !== null;
        const lineage = activeStageId === null ? undefined : pipelineLineage(activeStageId, edges);

        const distinctColors = new Map<string, string>();
        let colorIndex = 0;

        function markerIdFor(color: string): string {
          const existing = distinctColors.get(color);

          if (existing !== undefined) {
            return existing;
          }

          const created = `${markerPrefix}-${colorIndex}`;

          colorIndex += 1;

          distinctColors.set(color, created);

          return created;
        }

        const edgeRenderList = layout.edges.map((placed) => {
          const isLit = lineage === undefined || lineage.edgeIds.has(placed.edge.id);
          const stroke = edgeStrokeColor({ edge: placed.edge, isLit, isHighlighting });

          return { placed, isLit, markerUrl: markerIdFor(stroke) };
        });

        const dimmedEdges = edgeRenderList.filter((entry) => isHighlighting && !entry.isLit);
        const litEdges = edgeRenderList.filter((entry) => !isHighlighting || entry.isLit);

        return (
          <FigureFrame
            {...frame}
            figure={figureProps}
            footer={
              hasStages ? <ChartReadout id={readoutId}>{inspectedLabel(items, inspected)}</ChartReadout> : undefined
            }
          >
            <div ref={size.ref} {...stylex.props(styles.measure)}>
              {hasStages ? (
                <ChartPlot
                  role="group"
                  aria-label={plotLabel({
                    title,
                    marks: 'stages',
                    isSelectable: onSelectedChange !== undefined || onNavigate !== undefined,
                  })}
                  aria-describedby={readoutId}
                  {...stylex.props(styles.viewport, stylex.defaultMarker())}
                >
                  <div {...stylex.props(styles.canvas(layout.width, layout.height))}>
                    <svg width={layout.width} height={layout.height} aria-hidden {...stylex.props(styles.svg)}>
                      <defs>
                        {[...distinctColors.entries()].map(([color, id]) => (
                          <marker
                            key={id}
                            id={id}
                            markerWidth={7}
                            markerHeight={7}
                            refX={6}
                            refY={3.5}
                            orient="auto"
                            markerUnits="userSpaceOnUse"
                          >
                            <path d="M0,0.5 L6.5,3.5 L0,6.5 Z" {...stylex.props(styles.arrow(color))} />
                          </marker>
                        ))}
                      </defs>
                      {layout.groups.map((placed) => {
                        const isGroupLit =
                          lineage === undefined || placed.stageIds.some((stageId) => lineage.stageIds.has(stageId));

                        return (
                          <g
                            key={placed.group.id}
                            {...stylex.props(styles.transition, isHighlighting && !isGroupLit && styles.groupDim)}
                          >
                            <rect
                              x={placed.x}
                              y={placed.y}
                              width={placed.width}
                              height={placed.height}
                              rx={6}
                              {...stylex.props(styles.group)}
                            />
                            {placed.group.tone !== undefined && (
                              <line
                                x1={placed.x + 1}
                                y1={placed.y + 1}
                                x2={placed.x + placed.width - 1}
                                y2={placed.y + 1}
                                {...stylex.props(styles.groupAccent(chartToneColors[placed.group.tone]))}
                              />
                            )}
                            <svg
                              x={placed.x}
                              y={placed.y}
                              width={placed.width}
                              height={placed.height}
                              overflow="hidden"
                            >
                              <text x={14} y={21} {...stylex.props(styles.groupLabel)}>
                                {placed.group.label}
                                {placed.group.subtitle !== undefined && placed.group.subtitle.length > 0 && (
                                  <tspan {...stylex.props(styles.groupSubtitle)}>{` · ${placed.group.subtitle}`}</tspan>
                                )}
                              </text>
                            </svg>
                          </g>
                        );
                      })}
                      {dimmedEdges.map(({ placed, isLit, markerUrl }) => (
                        <PipelineEdgeSvg
                          key={placed.edge.id}
                          placed={placed}
                          isLit={isLit}
                          isHighlighting={isHighlighting}
                          markerUrl={markerUrl}
                        />
                      ))}
                      {litEdges.map(({ placed, isLit, markerUrl }) => (
                        <PipelineEdgeSvg
                          key={placed.edge.id}
                          placed={placed}
                          isLit={isLit}
                          isHighlighting={isHighlighting}
                          markerUrl={markerUrl}
                        />
                      ))}
                    </svg>
                    {layout.stages.map((placed) => (
                      <PipelineStageCard
                        key={placed.stage.id}
                        placed={placed}
                        groupLabel={
                          placed.stage.groupId === undefined ? undefined : groupById.get(placed.stage.groupId)?.label
                        }
                        isSelected={selected === placed.stage.id}
                        isInspected={inspected === placed.stage.id}
                        isCursor={!isHighlighting && cursor === placed.stage.id}
                        isDimmed={isHighlighting && lineage !== undefined && !lineage.stageIds.has(placed.stage.id)}
                        isSelectable={onSelectedChange !== undefined}
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                </ChartPlot>
              ) : (
                <FigureEmpty>{emptyLabel}</FigureEmpty>
              )}
            </div>
            <ChartData
              label={`${title} pipeline data`}
              columns={[
                { id: 'kind', label: 'Kind' },
                { id: 'description', label: 'Description' },
              ]}
              rows={[
                ...layout.stages.map((placed) => ({
                  id: `stage:${placed.stage.id}`,
                  values: [
                    'Stage',
                    formatStageSummary(
                      placed.stage,
                      placed.stage.groupId === undefined ? undefined : groupById.get(placed.stage.groupId)?.label,
                    ),
                  ],
                })),
                ...layout.groups.map((placed) => ({
                  id: `group:${placed.group.id}`,
                  values: [
                    'Group',
                    `${placed.group.label}: ${placed.stageIds
                      .map((stageId) => stageById.get(stageId)?.label ?? stageId)
                      .join(', ')}`,
                  ],
                })),
                ...layout.edges.map((placed) => {
                  const base = `${placed.source.stage.label} → ${placed.target.stage.label}`;
                  const detail = placed.edge.label === undefined ? base : `${base}: ${placed.edge.label}`;

                  return { id: `edge:${placed.edge.id}`, values: ['Edge', detail] };
                }),
              ]}
            />
          </FigureFrame>
        );
      }}
    />
  );
}

function PipelineStageCard({
  placed,
  groupLabel,
  isSelected,
  isInspected,
  isCursor,
  isDimmed,
  isSelectable,
  onNavigate,
}: {
  readonly placed: PlacedPipelineStage;
  readonly groupLabel: string | undefined;
  readonly isSelected: boolean;
  readonly isInspected: boolean;
  readonly isCursor: boolean;
  readonly isDimmed: boolean;
  readonly isSelectable: boolean;
  readonly onNavigate: ((stage: PipelineStage) => void) | undefined;
}): ReactNode {
  const { stage } = placed;
  const accessibleLabel = formatStageSummary(stage, groupLabel);

  const renderElement =
    stage.href === undefined ? (
      <button type="button" tabIndex={-1} aria-pressed={isSelectable ? isSelected : undefined} />
    ) : (
      <RouteLink
        href={stage.href}
        tabIndex={-1}
        onClick={(event) => {
          if (onNavigate !== undefined && isUnmodifiedPrimaryClick(event)) {
            event.preventDefault();
            onNavigate(stage);
          }
        }}
      />
    );

  return (
    <ChartMark
      value={stage.id}
      render={renderElement}
      aria-label={accessibleLabel}
      title={accessibleLabel}
      {...stylex.props(
        styles.stage,
        styles.transition,
        styles.stagePosition(placed.x, placed.y),
        styles.stageSize(placed.width, placed.height),
        styles.stageTone(chartToneColors[placed.tone]),
        isDimmed && styles.dim,
        isInspected && styles.stageInspected,
        isSelected && styles.stageSelected,
        isCursor && chartStyles.cursor,
      )}
    >
      <StageCardContent stage={stage} />
    </ChartMark>
  );
}
