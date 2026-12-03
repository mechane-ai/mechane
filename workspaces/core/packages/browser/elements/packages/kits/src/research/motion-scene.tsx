import * as stylex from '@stylexjs/stylex';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChartSeriesMarker } from '../../../charts/src/index.ts';
import { automaticTone, FigureFrame, SpatialLayer } from '../../../charts/src/plot/index.ts';
import { Row, Stack, Text } from '../../../core/src/index.ts';
import { SelectControl } from '../../../forms/src/index.ts';
import { spacing } from '../../../foundations/src/tokens.stylex.ts';
import { InvalidTick } from './motion-error.tsx';
import { motionSceneAt } from './motion-frame.ts';
import type { MotionClip, MotionView } from './motion-types.ts';
import { defaultMotionView, inspectedMetric, motionCamera, normalizeMotionView } from './motion-view.ts';

const styles = stylex.create({
  arms: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))',
    gap: spacing.xl,
    minWidth: 0,
  },
  pair: { gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: spacing.xl },
});

export type MotionLabels = {
  readonly tick: string;
  readonly metric: string;
  readonly zoom: string;
  readonly follow: string;
  readonly trails: string;
  readonly regions: string;
  readonly start: string;
  readonly moment: string;
  readonly actor: string;
  readonly sampled: string;
  readonly interpolated: string;
  readonly absent: string;
};

export const defaultMotionLabels: MotionLabels = {
  tick: 'Tick',
  metric: 'Metric history',
  zoom: 'Zoom',
  follow: 'Follow actor',
  trails: 'Trails',
  regions: 'Regions',
  start: 'Start',
  moment: 'Jump to moment',
  actor: 'Inspect actor',
  sampled: 'Recorded',
  interpolated: 'Estimated',
  absent: 'No position recorded',
};

export type MotionSceneProps = {
  readonly clip: MotionClip;
  readonly view?: MotionView | undefined;
  readonly onViewChange?: ((view: MotionView) => void) | undefined;
  readonly tick: number;
  readonly isInspecting?: boolean;
  readonly isGuided?: boolean;
  readonly locale?: string;
  readonly labels?: Partial<MotionLabels>;
};

function Arm({
  frame,
  view,
  onSelect,
  arm,
  isCompact,
  index,
  bounds,
  isInspecting,
  format,
  labels,
  metric,
}: {
  readonly metric: string | undefined;
  readonly view: MotionView;
  readonly onSelect: (id: string | null) => void;
  readonly frame: ReturnType<typeof motionSceneAt>[number];
  readonly isCompact: boolean;
  readonly arm: MotionClip['arms'][number];
  readonly index: number;
  readonly bounds: MotionClip['bounds'];
  readonly isInspecting: boolean;
  readonly format: Intl.NumberFormat;
  readonly labels: MotionLabels;
}): ReactNode {
  const selected = view.selected?.arm === index ? view.selected.id : null;
  const actor = frame.actors.find((point) => point.id === selected);
  const start = arm.tracks.length === 1 ? arm.tracks[0]?.points[0] : undefined;

  const note =
    actor?.note === undefined ? null : (
      <Text variant="caption">
        {format.format(actor.note[0])} · {actor.note[1]}
      </Text>
    );

  const shown = isInspecting ? frame.metrics.filter((entry) => entry.label === metric) : frame.metrics.slice(0, 2);
  const canInspect = isInspecting && arm.tracks.length > 0;

  const description = isInspecting
    ? arm.label
    : [
        frame.label,
        ...frame.regions.map((region) => region.label),
        ...frame.actors.map((point) => `${point.label} (${format.format(point.x)}, ${format.format(point.y)})`),
      ].join(', ');

  return (
    <Stack isCompact>
      <Row shouldSpaceBetween>
        <Row>
          <ChartSeriesMarker tone={automaticTone(index)} />
          <Text>
            <strong>{frame.label}</strong>
          </Text>
        </Row>
        {shown.map(({ label, value }) => (
          <Text key={label}>
            {label} <strong>{value === null ? '—' : format.format(value)}</strong>
          </Text>
        ))}
      </Row>
      <SpatialLayer
        destination={actor?.note?.[2]}
        isCompact={isCompact}
        origin={start === undefined ? undefined : { x: start[1], y: start[2], label: labels.start }}
        locale={format.resolvedOptions().locale}
        isDense={arm.tracks.length > 6}
        bounds={bounds}
        label={description}
        regions={view.showRegions ? frame.regions : []}
        showTrails={view.showTrails}
        onSelectedChange={isInspecting ? onSelect : undefined}
        points={frame.actors}
        tone={automaticTone(index)}
        shape={index % 2 === 0 ? 'circle' : 'diamond'}
        selected={selected}
      />
      {canInspect && (
        <Row>
          <SelectControl
            label={labels.actor}
            placeholder={labels.actor}
            items={Array.from(new Map(arm.tracks.map((track) => [track.id, track.label])), ([value, label]) => ({
              value,
              label: `${label} · ${value}`,
            }))}
            value={selected}
            onValueChange={onSelect}
          />
          {selected !== null && (
            <Text variant="caption">
              {actor === undefined
                ? labels.absent
                : `${actor.sampled ? labels.sampled : labels.interpolated} · ${format.format(actor.x)}, ${format.format(actor.y)}`}
            </Text>
          )}
          {note}
        </Row>
      )}
    </Stack>
  );
}

/** Draw one frame at an integer tick. Posters, movies and interactive playback share this rendering. */
export function MotionScene({
  clip,
  view: controlled,
  onViewChange,
  tick,
  isInspecting = false,
  isGuided = false,
  locale = 'en-US',
  labels: given,
}: MotionSceneProps): ReactNode {
  const labels = { ...defaultMotionLabels, ...given };
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });

  const [local, setLocal] = useState<MotionView>(defaultMotionView);
  const view = useMemo(() => normalizeMotionView(clip, controlled ?? local), [clip, controlled, local]);

  if (!Number.isSafeInteger(tick) || tick < clip.first || tick > clip.last) {
    return <InvalidTick title={clip.title} locale={locale} first={clip.first} last={clip.last} />;
  }

  const metric = inspectedMetric(clip, view);
  const frames = motionSceneAt(clip, tick);
  const selected = view.selected;
  const actor = selected === null ? undefined : frames[selected.arm]?.actors.find((item) => item.id === selected.id);
  const camera = motionCamera(clip.bounds, view, actor);

  function select(arm: number, id: string | null) {
    const next = { ...view, selected: id === null ? null : { arm, id }, isFollowing: id !== null && view.isFollowing };

    if (controlled === undefined) {
      setLocal(next);
    }

    onViewChange?.(next);
  }

  return (
    <FigureFrame
      title={clip.title}
      locale={locale}
      actions={
        <Text variant="caption">
          {labels.tick} {format.format(tick)}
        </Text>
      }
    >
      <div {...stylex.props(styles.arms, isGuided && clip.arms.length === 2 && styles.pair)}>
        {clip.arms.map((arm, index) => {
          const frame = frames[index];

          return frame === undefined ? null : (
            <Arm
              key={arm.label}
              isCompact={isGuided}
              arm={arm}
              metric={metric}
              index={index}
              view={view}
              onSelect={(id) => select(index, id)}
              bounds={camera}
              frame={frame}
              isInspecting={isInspecting}
              format={format}
              labels={labels}
            />
          );
        })}
      </div>
    </FigureFrame>
  );
}
