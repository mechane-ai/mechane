import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { hasUniqueIds } from '../chart-input.ts';
import { sum } from '../transforms/values.ts';

/** One compact readout shown along the bottom of a pipeline stage card. */
export type PipelineMetric = {
  readonly label: string;
  readonly value: string;
  /** Absent renders the value in default ink. */
  readonly tone?: 'neutral' | 'positive' | 'warning' | 'negative' | undefined;
};

/** One stage in a left-to-right pipeline. Its column follows from incoming edges unless `column` pins it. */
export type PipelineStage = {
  readonly id: string;
  readonly label: string;
  /** Absent omits the secondary line and keeps the card more compact. */
  readonly subtitle?: string | undefined;
  /** Absent leaves the stage outside any group box. */
  readonly groupId?: string | undefined;
  /** Explicit zero-based column override. Absent places the stage by longest-path topological depth. */
  readonly column?: number | undefined;
  /** Absent takes the tone from a `ToneScope`, the stage's group, or the next automatic series tone. */
  readonly tone?: ChartTone | undefined;
  /** Compact metrics rendered along the bottom of the card. Absent omits the metric row. */
  readonly metrics?: ReadonlyArray<PipelineMetric> | undefined;
  /** Destination route for clickable navigation. Absent renders the stage card as a button. */
  readonly href?: string | undefined;
};

/** A labelled container drawn around all stages that reference its `id`. */
export type PipelineGroup = {
  readonly id: string;
  readonly label: string;
  /** Absent shows only the group label in the top bar. */
  readonly subtitle?: string | undefined;
  /** Absent draws the group border in the neutral frame hairline. */
  readonly tone?: ChartTone | undefined;
};

/** A directed connection from one pipeline stage to another. */
export type PipelineEdge = {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  /** Optional caption placed near the curve midpoint when space allows. Absent draws no pill. */
  readonly label?: string | undefined;
  /** Draws a dashed stroke for optional, fallback, or modelled paths. Absent draws a solid stroke. */
  readonly isDashed?: boolean | undefined;
  /** Absent uses the default neutral edge stroke, strengthening to ink when highlighted. */
  readonly tone?: ChartTone | undefined;
};

export type PlacedPipelineStage = {
  readonly stage: PipelineStage;
  readonly tone: ChartTone;
  readonly column: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PlacedPipelineGroup = {
  readonly group: PipelineGroup;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly stageIds: ReadonlyArray<string>;
};

export type PlacedPipelineEdgeLabel = {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PlacedPipelineEdge = {
  readonly edge: PipelineEdge;
  readonly source: PlacedPipelineStage;
  readonly target: PlacedPipelineStage;
  readonly path: string;
  readonly labelBox: PlacedPipelineEdgeLabel | undefined;
};

export type PipelineLayout = {
  readonly stages: ReadonlyArray<PlacedPipelineStage>;
  readonly groups: ReadonlyArray<PlacedPipelineGroup>;
  readonly edges: ReadonlyArray<PlacedPipelineEdge>;
  readonly width: number;
  readonly height: number;
  readonly contentWidth: number;
  readonly columnCount: number;
};

export type PipelineLineage = { readonly stageIds: ReadonlySet<string>; readonly edgeIds: ReadonlySet<string> };

/** The render limits for `PipelineDiagram`. Larger inputs show an explicit message instead of truncating. */
export const pipelineLimits = { stages: 64, edges: 256, groups: 24, metricsPerStage: 4 } as const;

export const PIPELINE_STAGE_WIDTH_PX = 188;
const STAGE_HEIGHT_BASE_PX = 64;
const STAGE_HEIGHT_SUBTITLE_PX = 72;
const STAGE_HEIGHT_METRICS_PX = 76;
const STAGE_HEIGHT_FULL_PX = 88;
const COLUMN_GAP_BASE_PX = 56;
const COLUMN_GAP_LABELED_PX = 84;
const COLUMN_GAP_MAX_EXTRA_PX = 40;
const ROW_GAP_PX = 18;
const GROUP_PAD_X_PX = 16;
const GROUP_PAD_TOP_PX = 34;
const GROUP_PAD_BOTTOM_PX = 16;
const GROUP_GAP_PX = 16;
const CANVAS_PAD_PX = 20;
const EDGE_LABEL_HEIGHT_PX = 18;
const EDGE_LABEL_MAX_WIDTH_PX = 112;
const EDGE_LABEL_CHAR_PX = 6.2;
const EDGE_LABEL_PAD_X_PX = 12;
const COLLISION_MARGIN_PX = 4;
const BACK_EDGE_DROP_PX = 28;
const FORWARD_CONTROL_MIN_PX = 24;
const SELF_LOOP_OFFSET_X_PX = 16;
const SELF_LOOP_CONTROL_X_PX = 40;
const SELF_LOOP_CONTROL_Y_PX = 34;
const BEZIER_END_WEIGHT = 0.125;
const BEZIER_CONTROL_WEIGHT = 0.375;
const SIDES = 2;
const HALF = 0.5;

type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

type CubicPoints = {
  readonly startX: number;
  readonly startY: number;
  readonly cx1: number;
  readonly cy1: number;
  readonly cx2: number;
  readonly cy2: number;
  readonly endX: number;
  readonly endY: number;
};

type CurveGeometry = { readonly path: string; readonly midX: number; readonly midY: number };

function rectsOverlap(first: Rect, second: Rect, margin: number): boolean {
  const isHorizontallySeparate =
    first.x + first.width + margin <= second.x || second.x + second.width + margin <= first.x;

  const isVerticallySeparate =
    first.y + first.height + margin <= second.y || second.y + second.height + margin <= first.y;

  return !isHorizontallySeparate && !isVerticallySeparate;
}

/** Validates pipeline stages, edges, and groups before layout. Returns an explicit message on invalid input. */
export function validatePipeline({
  stages,
  edges,
  groups,
}: {
  readonly stages: ReadonlyArray<PipelineStage>;
  readonly edges: ReadonlyArray<PipelineEdge>;
  readonly groups: ReadonlyArray<PipelineGroup>;
}): string | undefined {
  const exceedsLimits =
    stages.length > pipelineLimits.stages ||
    edges.length > pipelineLimits.edges ||
    groups.length > pipelineLimits.groups;

  if (exceedsLimits) {
    return `This pipeline exceeds the render limit of ${pipelineLimits.stages} stages, ${pipelineLimits.edges} edges, or ${pipelineLimits.groups} groups. Supply a coarser grouping.`;
  }

  if (!hasUniqueIds(stages) || !hasUniqueIds(edges) || !hasUniqueIds(groups)) {
    return 'Pipeline stages, edges, and groups must have unique identifiers.';
  }

  const stageIds = new Set(stages.map((stage) => stage.id));
  const groupIds = new Set(groups.map((group) => group.id));

  for (const stage of stages) {
    if (stage.column !== undefined && (!Number.isInteger(stage.column) || stage.column < 0)) {
      return `Stage "${stage.label}" has an invalid column. Explicit columns must be non-negative integers.`;
    }

    if (stage.groupId !== undefined && !groupIds.has(stage.groupId)) {
      return `Stage "${stage.label}" references an unknown group "${stage.groupId}".`;
    }

    if (stage.metrics !== undefined && stage.metrics.length > pipelineLimits.metricsPerStage) {
      return `Stage "${stage.label}" exceeds the limit of ${pipelineLimits.metricsPerStage} metrics per stage.`;
    }
  }

  for (const edge of edges) {
    if (!stageIds.has(edge.sourceId) || !stageIds.has(edge.targetId)) {
      return 'Every pipeline edge must connect two supplied stages.';
    }
  }

  return undefined;
}

function stageHeight(stage: PipelineStage): number {
  const hasSubtitle = stage.subtitle !== undefined && stage.subtitle.length > 0;
  const hasMetrics = stage.metrics !== undefined && stage.metrics.length > 0;

  if (hasSubtitle && hasMetrics) {
    return STAGE_HEIGHT_FULL_PX;
  }

  if (hasMetrics) {
    return STAGE_HEIGHT_METRICS_PX;
  }

  if (hasSubtitle) {
    return STAGE_HEIGHT_SUBTITLE_PX;
  }

  return STAGE_HEIGHT_BASE_PX;
}

type TopologicalState = {
  readonly remaining: ReadonlyArray<PipelineStage>;
  readonly ordered: ReadonlyArray<PipelineStage>;
};

/** Advances Kahn topological sorting by one frontier, breaking cycles deterministically in supplied stage order. */
function advanceTopologicalOrder(state: TopologicalState, edges: ReadonlyArray<PipelineEdge>): TopologicalState {
  const remainingIds = new Set(state.remaining.map((stage) => stage.id));

  const ready = state.remaining.filter(
    (stage) =>
      !edges.some(
        (edge) => edge.targetId === stage.id && edge.sourceId !== stage.id && remainingIds.has(edge.sourceId),
      ),
  );

  const batch = ready.length > 0 ? ready : state.remaining.slice(0, 1);
  const pickedIds = new Set(batch.map((stage) => stage.id));

  return {
    ordered: state.ordered.concat(batch),
    remaining: state.remaining.filter((stage) => !pickedIds.has(stage.id)),
  };
}

function topologicalOrder(
  stages: ReadonlyArray<PipelineStage>,
  edges: ReadonlyArray<PipelineEdge>,
): ReadonlyArray<PipelineStage> {
  let state: TopologicalState = { remaining: stages, ordered: [] };

  for (const _ of stages) {
    if (state.remaining.length === 0) {
      break;
    }

    state = advanceTopologicalOrder(state, edges);
  }

  return state.ordered;
}

function relaxColumns({
  stages,
  edges,
  columns,
}: {
  readonly stages: ReadonlyArray<PipelineStage>;
  readonly edges: ReadonlyArray<PipelineEdge>;
  readonly columns: ReadonlyMap<string, number>;
}): ReadonlyMap<string, number> {
  return new Map(
    stages.map((stage) => {
      if (stage.column !== undefined) {
        return [stage.id, stage.column] as const;
      }

      const incoming = edges
        .filter((edge) => edge.targetId === stage.id)
        .map((edge) => (columns.get(edge.sourceId) ?? 0) + 1);

      return [stage.id, Math.max(0, ...incoming)] as const;
    }),
  );
}

/**
 * Assigns each stage a zero-based visual column index via longest-path topological depth. Explicit `stage.column`
 * overrides are respected, and cycle back-edges are skipped cleanly.
 */
function assignColumns(
  stages: ReadonlyArray<PipelineStage>,
  edges: ReadonlyArray<PipelineEdge>,
): ReadonlyMap<string, number> {
  const ordered = topologicalOrder(stages, edges);
  const rankOf = new Map(ordered.map((stage, index) => [stage.id, index]));

  const forwardEdges = edges.filter((edge) => {
    const sourceRank = rankOf.get(edge.sourceId);
    const targetRank = rankOf.get(edge.targetId);

    return sourceRank !== undefined && targetRank !== undefined && sourceRank < targetRank;
  });

  let rawColumns: ReadonlyMap<string, number> = new Map(stages.map((stage) => [stage.id, stage.column ?? 0] as const));

  for (const _ of stages) {
    rawColumns = relaxColumns({ stages, edges: forwardEdges, columns: rawColumns });
  }

  const distinct = [...new Set(rawColumns.values())].toSorted((first, second) => first - second);
  const slotOf = new Map(distinct.map((value, index) => [value, index]));

  return new Map(stages.map((stage) => [stage.id, slotOf.get(rawColumns.get(stage.id) ?? 0) ?? 0]));
}

/** Vertical spacing between two consecutive stages in one column, leaving room for group borders and headers. */
function verticalGapBetween(previous: PipelineStage, current: PipelineStage): number {
  if (previous.groupId === current.groupId) {
    return ROW_GAP_PX;
  }

  const isPreviousGrouped = previous.groupId !== undefined;
  const isCurrentGrouped = current.groupId !== undefined;

  if (isPreviousGrouped && isCurrentGrouped) {
    return GROUP_PAD_BOTTOM_PX + GROUP_GAP_PX + GROUP_PAD_TOP_PX;
  }

  if (isCurrentGrouped) {
    return ROW_GAP_PX + GROUP_PAD_TOP_PX;
  }

  return GROUP_PAD_BOTTOM_PX + ROW_GAP_PX;
}

function cubicGeometry({ startX, startY, cx1, cy1, cx2, cy2, endX, endY }: CubicPoints): CurveGeometry {
  const midX =
    BEZIER_END_WEIGHT * startX + BEZIER_CONTROL_WEIGHT * cx1 + BEZIER_CONTROL_WEIGHT * cx2 + BEZIER_END_WEIGHT * endX;

  const midY =
    BEZIER_END_WEIGHT * startY + BEZIER_CONTROL_WEIGHT * cy1 + BEZIER_CONTROL_WEIGHT * cy2 + BEZIER_END_WEIGHT * endY;

  return { path: `M${startX},${startY} C${cx1},${cy1} ${cx2},${cy2} ${endX},${endY}`, midX, midY };
}

function edgeCurve(source: PlacedPipelineStage, target: PlacedPipelineStage): CurveGeometry {
  if (source.stage.id === target.stage.id) {
    const centerX = source.x + source.width * HALF;
    const topY = source.y;

    return cubicGeometry({
      startX: centerX - SELF_LOOP_OFFSET_X_PX,
      startY: topY,
      cx1: centerX - SELF_LOOP_CONTROL_X_PX,
      cy1: topY - SELF_LOOP_CONTROL_Y_PX,
      cx2: centerX + SELF_LOOP_CONTROL_X_PX,
      cy2: topY - SELF_LOOP_CONTROL_Y_PX,
      endX: centerX + SELF_LOOP_OFFSET_X_PX,
      endY: topY,
    });
  }

  if (source.column === target.column) {
    const centerX = source.x + source.width * HALF;
    const isDownward = source.y < target.y;
    const startY = isDownward ? source.y + source.height : source.y;
    const endY = isDownward ? target.y : target.y + target.height;
    const midY = (startY + endY) * HALF;

    return cubicGeometry({
      startX: centerX,
      startY,
      cx1: centerX,
      cy1: midY,
      cx2: centerX,
      cy2: midY,
      endX: centerX,
      endY,
    });
  }

  if (target.x >= source.x + source.width) {
    const startX = source.x + source.width;
    const startY = source.y + source.height * HALF;
    const endX = target.x;
    const endY = target.y + target.height * HALF;
    const controlOffset = Math.max(FORWARD_CONTROL_MIN_PX, (endX - startX) * HALF);

    return cubicGeometry({
      startX,
      startY,
      cx1: startX + controlOffset,
      cy1: startY,
      cx2: endX - controlOffset,
      cy2: endY,
      endX,
      endY,
    });
  }

  // Backward cycle edge: curve smoothly beneath both cards so it stays clear of card text.
  const startX = source.x + source.width * HALF;
  const startY = source.y + source.height;
  const endX = target.x + target.width * HALF;
  const endY = target.y + target.height;
  const dropY = Math.max(startY, endY) + BACK_EDGE_DROP_PX;

  return cubicGeometry({ startX, startY, cx1: startX, cy1: dropY, cx2: endX, cy2: dropY, endX, endY });
}

type ColumnMeasurement = {
  readonly stages: ReadonlyArray<PipelineStage>;
  readonly heights: ReadonlyArray<number>;
  readonly offsets: ReadonlyArray<number>;
  readonly totalHeight: number;
};

function measureColumn(columnStages: ReadonlyArray<PipelineStage>): ColumnMeasurement {
  const heights = columnStages.map(stageHeight);

  const gaps = columnStages.map((stage, index) => {
    const previous = index > 0 ? columnStages[index - 1] : undefined;

    return previous === undefined ? 0 : verticalGapBetween(previous, stage);
  });

  const offsets = columnStages.map((_, index) => sum(heights.slice(0, index)) + sum(gaps.slice(0, index + 1)));

  return { stages: columnStages, heights, offsets, totalHeight: sum(heights) + sum(gaps) };
}

function candidateLabelBox({
  label,
  geometry,
  stages,
}: {
  readonly label: string | undefined;
  readonly geometry: CurveGeometry;
  readonly stages: ReadonlyArray<PlacedPipelineStage>;
}): PlacedPipelineEdgeLabel | undefined {
  if (label === undefined || label.length === 0) {
    return undefined;
  }

  const width = Math.min(EDGE_LABEL_MAX_WIDTH_PX, Math.round(label.length * EDGE_LABEL_CHAR_PX + EDGE_LABEL_PAD_X_PX));

  const candidate: Rect = {
    x: geometry.midX - width * HALF,
    y: geometry.midY - EDGE_LABEL_HEIGHT_PX * HALF,
    width,
    height: EDGE_LABEL_HEIGHT_PX,
  };

  const hasStageCollision = stages.some((stage) => rectsOverlap(candidate, stage, COLLISION_MARGIN_PX));

  return hasStageCollision ? undefined : { text: label, ...candidate };
}

type RawPlacedEdge = {
  readonly edge: PipelineEdge;
  readonly source: PlacedPipelineStage;
  readonly target: PlacedPipelineStage;
  readonly geometry: CurveGeometry;
};

function placeEdgeLabels(
  rawEdges: ReadonlyArray<RawPlacedEdge>,
  stages: ReadonlyArray<PlacedPipelineStage>,
): ReadonlyArray<PlacedPipelineEdge> {
  const candidates = rawEdges.map((item) =>
    candidateLabelBox({ label: item.edge.label, geometry: item.geometry, stages }),
  );

  return rawEdges.map((item, index) => {
    const candidate = candidates[index];

    const hasEarlierOverlap =
      candidate !== undefined &&
      candidates
        .slice(0, index)
        .some((earlier) => earlier !== undefined && rectsOverlap(candidate, earlier, COLLISION_MARGIN_PX));

    return {
      edge: item.edge,
      source: item.source,
      target: item.target,
      path: item.geometry.path,
      labelBox: hasEarlierOverlap ? undefined : candidate,
    };
  });
}

/**
 * Computes full deterministic left-to-right geometry for stages, auto-bounded group rectangles, and SVG edge paths with
 * collision-checked midpoint label pills. Expands column gaps slightly when extra width is available, and keeps natural
 * card width so narrow containers scroll smoothly instead of crushing cards.
 */
export function layoutPipeline({
  stages,
  edges,
  groups,
  plotWidth,
  toneOf,
}: {
  readonly stages: ReadonlyArray<PipelineStage>;
  readonly edges: ReadonlyArray<PipelineEdge>;
  readonly groups: ReadonlyArray<PipelineGroup>;
  readonly plotWidth: number;
  readonly toneOf: (stage: PipelineStage, index: number) => ChartTone;
}): PipelineLayout {
  if (stages.length === 0) {
    return { stages: [], groups: [], edges: [], width: plotWidth, height: 0, contentWidth: 0, columnCount: 0 };
  }

  const columnOf = assignColumns(stages, edges);
  const columnCount = Math.max(1, ...[...columnOf.values()].map((column) => column + 1));

  const columns = Array.from({ length: columnCount }, (_, column) =>
    stages.filter((stage) => columnOf.get(stage.id) === column),
  );

  const hasEdgeLabels = edges.some((edge) => edge.label !== undefined && edge.label.length > 0);
  const baseColumnGap = hasEdgeLabels ? COLUMN_GAP_LABELED_PX : COLUMN_GAP_BASE_PX;
  const hasLeftGroup = columns[0]?.some((stage) => stage.groupId !== undefined) === true;
  const hasRightGroup = columns[columnCount - 1]?.some((stage) => stage.groupId !== undefined) === true;

  const horizontalMargin =
    CANVAS_PAD_PX * SIDES + (hasLeftGroup ? GROUP_PAD_X_PX : 0) + (hasRightGroup ? GROUP_PAD_X_PX : 0);

  const baseContentWidth =
    columnCount * PIPELINE_STAGE_WIDTH_PX + Math.max(0, columnCount - 1) * baseColumnGap + horizontalMargin;

  const extraPerGap =
    columnCount > 1 && plotWidth > baseContentWidth
      ? Math.min(COLUMN_GAP_MAX_EXTRA_PX, (plotWidth - baseContentWidth) / (columnCount - 1))
      : 0;

  const columnGap = baseColumnGap + extraPerGap;
  const columnLayouts = columns.map(measureColumn);
  const maxColumnHeight = Math.max(0, ...columnLayouts.map((column) => column.totalHeight));
  const stageIndexById = new Map(stages.map((stage, index) => [stage.id, index]));

  const rawPlacedStages = columnLayouts.flatMap((column, columnIndex) => {
    const startY = (maxColumnHeight - column.totalHeight) * HALF;
    const x = columnIndex * (PIPELINE_STAGE_WIDTH_PX + columnGap);

    return column.stages.map((stage, rowIndex): PlacedPipelineStage => {
      const stageIndex = stageIndexById.get(stage.id) ?? 0;

      return {
        stage,
        tone: toneOf(stage, stageIndex),
        column: columnIndex,
        x,
        y: startY + (column.offsets[rowIndex] ?? 0),
        width: PIPELINE_STAGE_WIDTH_PX,
        height: column.heights[rowIndex] ?? STAGE_HEIGHT_BASE_PX,
      };
    });
  });

  const rawPlacedGroups = groups.flatMap((group): ReadonlyArray<PlacedPipelineGroup> => {
    const members = rawPlacedStages.filter((placed) => placed.stage.groupId === group.id);

    if (members.length === 0) {
      return [];
    }

    const minX = Math.min(...members.map((member) => member.x));
    const minY = Math.min(...members.map((member) => member.y));
    const maxRight = Math.max(...members.map((member) => member.x + member.width));
    const maxBottom = Math.max(...members.map((member) => member.y + member.height));

    return [
      {
        group,
        x: minX - GROUP_PAD_X_PX,
        y: minY - GROUP_PAD_TOP_PX,
        width: maxRight - minX + GROUP_PAD_X_PX * SIDES,
        height: maxBottom - minY + GROUP_PAD_TOP_PX + GROUP_PAD_BOTTOM_PX,
        stageIds: members.map((member) => member.stage.id),
      },
    ];
  });

  const allBoxes: ReadonlyArray<Rect> = [...rawPlacedStages, ...rawPlacedGroups];
  const minX = Math.min(...allBoxes.map((box) => box.x));
  const minY = Math.min(...allBoxes.map((box) => box.y));
  const maxX = Math.max(...allBoxes.map((box) => box.x + box.width));
  const maxY = Math.max(...allBoxes.map((box) => box.y + box.height));

  const hasBackEdge = edges.some((edge) => {
    const sourceColumn = columnOf.get(edge.sourceId) ?? 0;
    const targetColumn = columnOf.get(edge.targetId) ?? 0;

    return targetColumn < sourceColumn;
  });

  const extraBottom = hasBackEdge ? BACK_EDGE_DROP_PX : 0;
  const contentWidth = maxX - minX + CANVAS_PAD_PX * SIDES;
  const canvasWidth = Math.max(plotWidth, contentWidth);
  const shiftX = CANVAS_PAD_PX - minX + Math.max(0, (canvasWidth - contentWidth) * HALF);
  const shiftY = CANVAS_PAD_PX - minY;
  const height = maxY - minY + CANVAS_PAD_PX * SIDES + extraBottom;

  const placedStages = rawPlacedStages.map((placed) => ({ ...placed, x: placed.x + shiftX, y: placed.y + shiftY }));
  const placedGroups = rawPlacedGroups.map((placed) => ({ ...placed, x: placed.x + shiftX, y: placed.y + shiftY }));
  const placedStageById = new Map(placedStages.map((placed) => [placed.stage.id, placed]));

  const rawEdges = edges.flatMap((edge): ReadonlyArray<RawPlacedEdge> => {
    const source = placedStageById.get(edge.sourceId);
    const target = placedStageById.get(edge.targetId);

    if (source === undefined || target === undefined) {
      return [];
    }

    return [{ edge, source, target, geometry: edgeCurve(source, target) }];
  });

  const placedEdges = placeEdgeLabels(rawEdges, placedStages);

  return {
    stages: placedStages,
    groups: placedGroups,
    edges: placedEdges,
    width: canvasWidth,
    height,
    contentWidth,
    columnCount,
  };
}

function expandLineageDirection({
  stageIds,
  edgeIds,
  edges,
  direction,
}: {
  readonly stageIds: ReadonlySet<string>;
  readonly edgeIds: ReadonlySet<string>;
  readonly edges: ReadonlyArray<PipelineEdge>;
  readonly direction: 'upstream' | 'downstream';
}): PipelineLineage {
  const matched = edges.filter((edge) =>
    direction === 'upstream' ? stageIds.has(edge.targetId) : stageIds.has(edge.sourceId),
  );

  return {
    stageIds: new Set([
      ...stageIds,
      ...matched.map((edge) => (direction === 'upstream' ? edge.sourceId : edge.targetId)),
    ]),
    edgeIds: new Set([...edgeIds, ...matched.map((edge) => edge.id)]),
  };
}

function traverseDirection({
  startId,
  edges,
  direction,
}: {
  readonly startId: string;
  readonly edges: ReadonlyArray<PipelineEdge>;
  readonly direction: 'upstream' | 'downstream';
}): PipelineLineage {
  let lineage: PipelineLineage = { stageIds: new Set([startId]), edgeIds: new Set() };
  let hasChanged = true;

  while (hasChanged) {
    const next = expandLineageDirection({ stageIds: lineage.stageIds, edgeIds: lineage.edgeIds, edges, direction });

    hasChanged = next.stageIds.size > lineage.stageIds.size || next.edgeIds.size > lineage.edgeIds.size;
    lineage = next;
  }

  return lineage;
}

/**
 * Computes the complete upstream ancestor and downstream descendant lineage for `stageId` via BFS over `edges`. Only
 * edges lying on an upstream path into `stageId` or a downstream path out of `stageId` are included.
 */
export function pipelineLineage(stageId: string, edges: ReadonlyArray<PipelineEdge>): PipelineLineage {
  const upstream = traverseDirection({ startId: stageId, edges, direction: 'upstream' });
  const downstream = traverseDirection({ startId: stageId, edges, direction: 'downstream' });

  return {
    stageIds: new Set([...upstream.stageIds, ...downstream.stageIds]),
    edgeIds: new Set([...upstream.edgeIds, ...downstream.edgeIds]),
  };
}
