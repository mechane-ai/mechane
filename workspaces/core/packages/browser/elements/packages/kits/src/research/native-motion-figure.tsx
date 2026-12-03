import * as stylex from '@stylexjs/stylex';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FigureFrame } from '../../../charts/src/plot/index.ts';
import { Button, Row, Stack, Text } from '../../../core/src/index.ts';
import { SegmentedControl } from '../../../forms/src/index.ts';
import { useVisibleMotion } from '../../../foundations/src/visible-motion.ts';
import { MotionFigure } from './motion-figure.tsx';
import type { MotionFigureProps } from './motion-figure.tsx';
import { nativeMotionTime } from './native-motion.ts';
import type { NativeMotionMapping } from './native-motion.ts';

export type NativeMotionSource = { readonly src: string; readonly mapping: NativeMotionMapping };
type LazySource = { readonly load: () => Promise<NativeMotionSource> };

export type NativeMotionFigureProps = MotionFigureProps & {
  readonly native?: NativeMotionSource | LazySource;
  readonly isNative?: boolean;
  readonly onNativeChange?: (isNative: boolean) => void;
};

const styles = stylex.create({
  footage: { display: 'block', width: '100%', aspectRatio: '16 / 9', maxHeight: '70dvh', objectFit: 'contain' },
});

const playback = { minRate: 0.25, maxRate: 4, driftFrames: 2, seekTolerance: 0.001 } as const;

function Footage({
  source,
  tick,
  rate,
  isPlaying,
  label,
  onError,
}: {
  readonly source: NativeMotionSource;
  readonly tick: number;
  readonly rate: number;
  readonly isPlaying: boolean;
  readonly label: string;
  readonly onError: () => void;
}): ReactNode {
  const video = useRef<HTMLVideoElement>(null);
  const { ref, isActive } = useVisibleMotion(isPlaying, true);
  const [hasMetadata, setMetadata] = useState(false);
  const [canPlay, setCanPlay] = useState(true);
  const { mapping } = source;
  const speed = rate * mapping.secondsPerTick;

  const canUseRate = speed >= playback.minRate && speed <= playback.maxRate;
  const isAdvancing = isActive && tick < mapping.lastTick;
  const shouldPlay = isAdvancing && canPlay && canUseRate;

  const time = nativeMotionTime(mapping, tick);
  const tolerance = shouldPlay ? playback.driftFrames / mapping.fps : playback.seekTolerance;

  useEffect(() => {
    const element = video.current;

    if (element !== null && hasMetadata && Math.abs(element.currentTime - time) > tolerance) {
      element.currentTime = time;
    }
  }, [time, tolerance, hasMetadata]);

  useEffect(() => {
    const element = video.current;

    if (element === null || !hasMetadata || !shouldPlay) {
      return;
    }

    let isCurrent = true;
    element.playbackRate = speed;

    void element.play().catch(() => {
      if (isCurrent) {
        setCanPlay(false);
      }
    });

    return () => {
      isCurrent = false;

      element.pause();
    };
  }, [shouldPlay, speed, hasMetadata]);

  return (
    <div ref={ref}>
      <video
        ref={video}
        src={source.src}
        muted
        playsInline
        preload="auto"
        aria-label={label}
        onError={onError}
        onLoadedMetadata={(event) => {
          const end = nativeMotionTime(mapping, mapping.lastTick);

          if (
            !Number.isFinite(event.currentTarget.duration) ||
            end >= event.currentTarget.duration + playback.seekTolerance
          ) {
            onError();
          } else {
            setMetadata(true);
          }
        }}
        {...stylex.props(styles.footage)}
      />
    </div>
  );
}

export function NativeMotionFigure({
  native,
  isNative: controlled,
  onNativeChange,
  isPlaying: controlledPlaying,
  onPlayingChange,
  speed: controlledSpeed,
  onSpeedChange,
  ...props
}: NativeMotionFigureProps): ReactNode {
  const locale = props.locale ?? 'en-US';
  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const [isNativeLocal, setNative] = useState(false);
  const [isPlayingLocal, setPlaying] = useState(false);
  const [localSpeed, setSpeed] = useState(props.clip.speed);
  const isNative = controlled ?? isNativeLocal;
  const isPlaying = controlledPlaying ?? isPlayingLocal;
  const speed = controlledSpeed ?? localSpeed;

  const [loaded, setLoaded] = useState<{ readonly request: LazySource; readonly source: NativeMotionSource } | null>(
    null,
  );

  const [failed, setFailed] = useState<NativeMotionFigureProps['native']>(undefined);
  const lazy = native !== undefined && 'load' in native ? native : undefined;

  const source =
    native !== undefined && 'src' in native ? native : loaded?.request === lazy ? loaded?.source : undefined;

  function select(useFootage: boolean) {
    setFailed(undefined);
    setNative(useFootage);
    onNativeChange?.(useFootage);
  }

  const fail = useEffectEvent(() => setFailed(native));

  useEffect(() => {
    if (!isNative || lazy === undefined || loaded?.request === lazy) {
      return;
    }

    let isCurrent = true;

    void lazy.load().then(
      (result) => {
        if (isCurrent) {
          setLoaded({ request: lazy, source: result });
        }
      },
      () => {
        if (isCurrent) {
          fail();
        }
      },
    );

    return () => {
      isCurrent = false;
    };
  }, [lazy, isNative, loaded?.request]);

  function play(shouldPlay: boolean) {
    setPlaying(shouldPlay);
    onPlayingChange?.(shouldPlay);
  }

  function changeSpeed(next: number) {
    setSpeed(next);
    onSpeedChange?.(next);
  }

  const mapping = source?.mapping;
  const inRange = mapping !== undefined && props.tick >= mapping.firstTick && props.tick <= mapping.lastTick;
  const hasError = native !== undefined && failed === native;
  const available = isNative && !hasError ? source : undefined;
  const showFootage = available !== undefined && inRange;
  const outsideWindow = available !== undefined && mapping !== undefined && !inRange;

  return (
    <Stack isCompact>
      {native !== undefined && (
        <SegmentedControl.Root
          aria-label="Replay view"
          value={isNative ? 'footage' : 'map'}
          onValueChange={(value) => select(value === 'footage')}
        >
          <SegmentedControl.Item value="map">Map</SegmentedControl.Item>
          <SegmentedControl.Item value="footage">Footage</SegmentedControl.Item>
        </SegmentedControl.Root>
      )}
      {isNative && hasError && (
        <Text role="status" variant="caption">
          Footage unavailable. Showing the map.
        </Text>
      )}
      {outsideWindow && (
        <Row>
          <Text variant="caption">
            Footage covers ticks {mapping.firstTick}–{mapping.lastTick}.
          </Text>
          <Button
            variant="ghost"
            onClick={() => {
              play(false);
              props.onTickChange(mapping.firstTick);
            }}
          >
            Go to footage
          </Button>
        </Row>
      )}
      <MotionFigure
        {...props}
        isPlaying={isPlaying}
        onPlayingChange={play}
        speed={speed}
        onSpeedChange={changeSpeed}
        scene={
          showFootage ? (
            <FigureFrame
              title={props.clip.title}
              locale={locale}
              description={props.clip.arms[available.mapping.arm]?.label}
              actions={
                <Text variant="caption">
                  {props.labels?.tick ?? 'Tick'} {format.format(props.tick)}
                </Text>
              }
            >
              <Footage
                key={available.src}
                source={available}
                tick={props.tick}
                isPlaying={isPlaying}
                rate={speed * props.clip.hz}
                label={props.clip.arms[available.mapping.arm]?.label ?? props.clip.title}
                onError={() => setFailed(native)}
              />
            </FigureFrame>
          ) : (
            props.scene
          )
        }
      />
    </Stack>
  );
}
