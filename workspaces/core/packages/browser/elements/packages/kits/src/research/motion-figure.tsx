import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PlaybackBar, TimelineScrubber } from '../../../content/src/index.ts';
import { Button, Row, Stack, Text } from '../../../core/src/index.ts';
import { SelectControl } from '../../../forms/src/index.ts';
import { useVisibleMotion } from '../../../foundations/src/visible-motion.ts';
import { defaultMotionLabels, MotionScene } from './motion-scene.tsx';
import type { MotionSceneProps } from './motion-scene.tsx';

export type MotionFigureProps = MotionSceneProps & {
  readonly onTickChange: (tick: number) => void;
  readonly isPlaying?: boolean;
  readonly onPlayingChange?: (isPlaying: boolean) => void;
};

/** Play only on request. Pause on every seek and when the reader enables reduced motion. */
export function MotionFigure({
  clip,
  tick,
  onTickChange,
  isPlaying: controlled,
  onPlayingChange,
  isInspecting = false,
  isGuided = false,
  locale = 'en-US',
  labels: given,
}: MotionFigureProps): ReactNode {
  const labels = { ...defaultMotionLabels, ...given };
  const [isLocallyPlaying, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(clip.speed);
  const isPlaying = controlled ?? isLocallyPlaying;
  const { ref, isActive } = useVisibleMotion(isPlaying, true);
  const markers = useMemo(() => clip.moments.map(({ id, label, tick: position }) => ({ id, label, position })), [clip]);
  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  function play(shouldPlay: boolean) {
    if (shouldPlay && tick === clip.last) {
      onTickChange(clip.first);
    }

    if (controlled === undefined) {
      setPlaying(shouldPlay);
    }

    onPlayingChange?.(shouldPlay);
  }

  function seek(next: number) {
    play(false);
    onTickChange(Math.min(clip.last, Math.max(clip.first, next)));
  }

  const pause = useEffectEvent(() => play(false));

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');

    function change() {
      if (preference.matches) {
        pause();
      }
    }

    preference.addEventListener('change', change);

    return () => preference.removeEventListener('change', change);
  }, []);

  const current = useEffectEvent(() => tick);

  const advance = useEffectEvent((next: number) => {
    if (next !== tick) {
      onTickChange(next);
    }

    if (next === clip.last) {
      play(false);
    }
  });

  useEffect(() => {
    if (!isActive) {
      return;
    }

    const started = performance.now();
    const first = current();
    let frame = requestAnimationFrame(draw);

    function draw(now: number) {
      const elapsed = Math.max(0, now - started);
      const steps = Math.floor((elapsed * clip.hz * speed) / 1000);
      const next = Math.min(clip.last, first + steps);

      advance(next);

      if (next !== clip.last) {
        frame = requestAnimationFrame(draw);
      }
    }

    return () => cancelAnimationFrame(frame);
  }, [clip.hz, clip.last, isActive, speed]);

  const active = clip.moments.find((moment) => moment.tick === tick);

  const recent = clip.moments
    .filter((moment) => moment.tick <= tick)
    .toSorted((left, right) => right.tick - left.tick)[0];

  return (
    <div ref={ref}>
      <Stack isCompact>
        <MotionScene
          isGuided={isGuided}
          clip={clip}
          tick={tick}
          isInspecting={isInspecting}
          locale={locale}
          labels={labels}
        />
        <TimelineScrubber
          label={labels.tick}
          min={clip.first}
          max={clip.last}
          value={tick}
          markers={markers}
          onValueChange={seek}
          onScrubStart={() => play(false)}
          onMarkerSelect={() => play(false)}
          formatValue={(value) => format.format(value)}
        />
        <PlaybackBar
          isPlaying={isPlaying}
          onPlayingChange={play}
          speed={speed}
          onSpeedChange={setSpeed}
          onStepBackward={() => seek(tick - 1)}
          onStepForward={() => seek(tick + 1)}
          isDisabled={clip.first === clip.last}
        />
        {isGuided || clip.moments.length === 0 ? null : clip.moments.length <= 5 ? (
          <Row>
            {clip.moments.map((moment) => (
              <Button
                key={moment.id}
                variant={moment === active ? 'outline' : 'ghost'}
                onClick={() => seek(moment.tick)}
              >
                {moment.label}
              </Button>
            ))}
          </Row>
        ) : (
          <SelectControl
            label={labels.moment}
            placeholder={labels.moment}
            items={clip.moments.map(({ id, label, tick: at }) => ({
              value: id,
              label: `${format.format(at)} · ${label}`,
            }))}
            value={active?.id ?? null}
            onValueChange={(id) => {
              const moment = clip.moments.find((item) => item.id === id);

              if (moment !== undefined) {
                seek(moment.tick);
              }
            }}
          />
        )}
        {isInspecting && recent !== undefined && (
          <Text variant="caption">
            {format.format(recent.tick)} · {recent.label}
            {recent.detail === undefined ? '' : ` · ${recent.detail}`}
          </Text>
        )}
      </Stack>
    </div>
  );
}
