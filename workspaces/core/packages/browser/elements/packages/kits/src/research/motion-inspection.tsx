import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { automaticTone, StepHistory } from '../../../charts/src/plot/index.ts';
import { Row } from '../../../core/src/index.ts';
import { Checkbox, Field, SelectControl } from '../../../forms/src/index.ts';
import type { MotionLabels } from './motion-scene.tsx';
import type { MotionClip, MotionView } from './motion-types.ts';
import { motionZoomLevels } from './motion-types.ts';

function LayerControl({
  label,
  isChecked,
  onChange,
  isDisabled = false,
}: {
  readonly label: string;
  readonly isChecked: boolean;
  readonly onChange: (isOn: boolean) => void;
  readonly isDisabled?: boolean;
}): ReactNode {
  return (
    <Field.Root disabled={isDisabled}>
      <Field.Label>
        <Row>
          <Checkbox.Root checked={isChecked} onCheckedChange={onChange} disabled={isDisabled}>
            <Checkbox.Indicator />
          </Checkbox.Root>
          {label}
        </Row>
      </Field.Label>
    </Field.Root>
  );
}

export function MotionInspection({
  clip,
  view,
  onChange,
  labels,
  hasMap,
}: {
  readonly clip: MotionClip;
  readonly view: MotionView;
  readonly onChange: (view: MotionView) => void;
  readonly labels: MotionLabels;
  readonly hasMap: boolean;
}): ReactNode {
  const metrics = useMemo(
    () => [...new Set(clip.arms.flatMap((arm) => (arm.metrics ?? []).map((metric) => metric.label)))],
    [clip],
  );

  const metric = view.metric ?? metrics[0] ?? null;
  const hasRegions = clip.arms.some((arm) => (arm.regions?.length ?? 0) > 0);

  return (
    <Row>
      {metrics.length > 0 && (
        <SelectControl
          label={labels.metric}
          items={metrics.map((label) => ({ value: label, label }))}
          value={metric}
          onValueChange={(nextMetric) => {
            if (nextMetric !== null) {
              onChange({ ...view, metric: nextMetric });
            }
          }}
        />
      )}
      {hasMap && (
        <>
          <SelectControl
            label={labels.zoom}
            items={motionZoomLevels.map((zoom) => ({ value: String(zoom), label: `${zoom}×` }))}
            value={String(view.zoom)}
            onValueChange={(choice) => {
              const zoom = motionZoomLevels.find((level) => String(level) === choice);

              if (zoom !== undefined) {
                onChange({ ...view, zoom, isFollowing: zoom > 1 && view.isFollowing });
              }
            }}
          />
          <LayerControl
            label={labels.trails}
            isChecked={view.showTrails}
            onChange={(showTrails) => onChange({ ...view, showTrails })}
          />
          {hasRegions && (
            <LayerControl
              label={labels.regions}
              isChecked={view.showRegions}
              onChange={(showRegions) => onChange({ ...view, showRegions })}
            />
          )}
          <LayerControl
            label={labels.follow}
            isChecked={view.isFollowing}
            isDisabled={view.selected === null}
            onChange={(isFollowing) =>
              onChange({ ...view, isFollowing, zoom: isFollowing && view.zoom === 1 ? 2 : view.zoom })
            }
          />
        </>
      )}
    </Row>
  );
}

export function MotionHistory({ clip, metric }: { readonly clip: MotionClip; readonly metric: string }): ReactNode {
  const series = useMemo(
    () =>
      clip.arms.flatMap((arm, index) => {
        const history = arm.metrics?.find((item) => item.label === metric);

        return history === undefined ? [] : [{ id: String(index), tone: automaticTone(index), values: history.values }];
      }),
    [clip, metric],
  );

  return <StepHistory series={series} first={clip.first} last={clip.last} />;
}
