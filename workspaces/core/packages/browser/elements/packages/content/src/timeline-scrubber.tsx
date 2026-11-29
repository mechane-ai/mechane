import * as stylex from '@stylexjs/stylex';
import { clamp, fractionOf, maxOnGrid, scrubTo, stepBy, stepFromKey, valueAt } from '@ui-sdk/core/number';
import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import type { PlacementStyle } from '../../foundations/src/style-composition.ts';
import { chartColors, colors, controls, motion, radii, spacing } from '../../foundations/src/tokens.stylex.ts';

export type TimelineMarkerTone = 'neutral' | 'positive' | 'warning' | 'negative' | 'accent';

export type TimelineMarker = {
  readonly id: string;
  readonly position: number;
  readonly tone?: TimelineMarkerTone;
  readonly label: string;
};

export type TimelineScrubberProps = {
  readonly value: number;
  readonly max: number;
  readonly min?: number;
  readonly step?: number;
  readonly onValueChange: (value: number) => void;
  readonly onScrubStart?: () => void;
  readonly onScrubEnd?: () => void;
  readonly markers?: ReadonlyArray<TimelineMarker>;
  readonly onMarkerSelect?: (marker: TimelineMarker) => void;
  readonly formatValue?: (value: number) => string;
  readonly isDisabled?: boolean;
  /** Accessible name applied to the scrubber slider. */
  readonly label: string;
  readonly xstyle?: PlacementStyle;
};

type ResolvedMarker = { readonly marker: TimelineMarker; readonly position: number };

type PendingMarkerSelection = {
  readonly marker: TimelineMarker;
  readonly position: number;
  readonly startClientX: number;
  readonly startClientY: number;
};

const THUMB_SIZE = 14;
const THUMB_HALF = THUMB_SIZE / 2;
const MARKER_WIDTH = 6;
const MARKER_HEIGHT = 12;
const TRACK_HEIGHT = 4;
const LARGE_STEP_RATIO = 0.1;
const DRAG_THRESHOLD_PIXELS = 4;
const MARKER_LAYER_Z_INDEX = 1;
const THUMB_LAYER_Z_INDEX = 2;

const styles = stylex.create({
  root: {
    'position': 'relative',
    'isolation': 'isolate',
    'width': '100%',
    'minWidth': 0,
    'boxSizing': 'border-box',
    'paddingInline': THUMB_HALF,
    'touchAction': 'none',
    'userSelect': 'none',
    ':is([data-disabled])': { opacity: controls.disabledOpacity },
  },
  slider: {
    'position': 'relative',
    'display': 'flex',
    'alignItems': 'center',
    'width': '100%',
    'minHeight': { default: controls.height, [conditions.coarsePointer]: controls.coarseTarget },
    'touchAction': 'none',
    'userSelect': 'none',
    'cursor': 'pointer',
    'outlineStyle': 'none',
    ':is([data-disabled])': { cursor: 'default' },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 2,
      borderRadius: radii.sm,
    },
  },
  rail: {
    position: 'relative',
    width: '100%',
    height: TRACK_HEIGHT,
    borderRadius: radii.sm,
    backgroundColor: colors.line,
  },
  fill: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: 0,
    borderRadius: radii.sm,
    backgroundColor: colors.ink,
    pointerEvents: 'none',
  },
  fillWidth: (width: string) => ({ width }),
  thumb: {
    position: 'absolute',
    top: '50%',
    zIndex: THUMB_LAYER_Z_INDEX,
    boxSizing: 'border-box',
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    transform: 'translate(-50%, -50%)',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.ink,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    pointerEvents: 'none',
    transitionProperty: 'transform',
    transitionDuration: { default: motion.duration, [conditions.reducedMotion]: '0ms' },
    transitionTimingFunction: motion.easing,
  },
  thumbHover: {
    transform: { default: 'translate(-50%, -50%)', [conditions.hoverPointer]: 'translate(-50%, -50%) scale(1.12)' },
  },
  thumbDragging: {
    backgroundColor: colors.canvas,
    transform: 'translate(-50%, -50%) scale(1.15)',
    transitionDuration: '0ms',
  },
  insetOffset: (insetInlineStart: string) => ({ insetInlineStart }),
  markersLayer: {
    position: 'absolute',
    insetBlock: 0,
    insetInline: THUMB_HALF,
    zIndex: MARKER_LAYER_Z_INDEX,
    pointerEvents: 'none',
  },
  markerButton: {
    'position': 'absolute',
    'top': '50%',
    'display': 'inline-flex',
    'alignItems': 'center',
    'justifyContent': 'center',
    'padding': 0,
    'margin': 0,
    'borderWidth': 0,
    'borderRadius': radii.sm,
    'backgroundColor': 'transparent',
    'width': { default: spacing.md, [conditions.coarsePointer]: spacing.lg },
    'height': { default: controls.height, [conditions.coarsePointer]: controls.coarseTarget },
    'transform': 'translate(-50%, -50%)',
    'touchAction': 'none',
    'userSelect': 'none',
    'cursor': 'pointer',
    'pointerEvents': 'auto',
    ':disabled': { cursor: 'default' },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
    ':hover:not(:disabled)': {
      transform: { default: 'translate(-50%, -50%)', [conditions.hoverPointer]: 'translate(-50%, -50%) scale(1.18)' },
    },
    'transitionProperty': 'transform',
    'transitionDuration': { default: motion.duration, [conditions.reducedMotion]: '0ms' },
    'transitionTimingFunction': motion.easing,
  },
  markerPip: {
    display: 'block',
    boxSizing: 'border-box',
    width: MARKER_WIDTH,
    height: MARKER_HEIGHT,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.surface,
  },
  toneNeutral: { backgroundColor: colors.muted },
  tonePositive: { backgroundColor: colors.accent },
  toneWarning: { backgroundColor: colors.warning },
  toneNegative: { backgroundColor: colors.danger },
  toneAccent: { backgroundColor: chartColors.series3 },
});

const markerToneStyles = {
  neutral: styles.toneNeutral,
  positive: styles.tonePositive,
  warning: styles.toneWarning,
  negative: styles.toneNegative,
  accent: styles.toneAccent,
} satisfies Record<TimelineMarkerTone, stylex.StyleXStyles>;

function capturePointer(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointer events without an active browser pointer cannot be captured.
  }
}

function releasePointer(element: HTMLElement, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when no browser pointer capture is held.
  }
}

function findPressedMarker(
  target: EventTarget | null,
  markers: ReadonlyArray<ResolvedMarker>,
): ResolvedMarker | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }

  const markerElement = target.closest('[data-marker-id]');

  if (!(markerElement instanceof HTMLElement)) {
    return undefined;
  }

  const markerId = markerElement.dataset['markerId'];

  if (markerId === undefined) {
    return undefined;
  }

  return markers.find((entry) => entry.marker.id === markerId);
}

type ScrubRange = { readonly min: number; readonly max: number; readonly step: number };

function snapScrubValue(raw: number, range: ScrubRange): number {
  const gridMax = maxOnGrid(range);

  if (gridMax < range.max && raw >= (gridMax + range.max) / 2) {
    return range.max;
  }

  return clamp(scrubTo(raw, range).value, range.min, range.max);
}

/**
 * Accessible horizontal scrub track for media or simulation timelines with optional clickable event markers. Supports
 * keyboard stepping, pointer capture dragging, and marker jump selection while leaving playback timing to the caller.
 */
export function TimelineScrubber({
  value,
  max,
  min = 0,
  step = 1,
  onValueChange,
  onScrubStart,
  onScrubEnd,
  markers,
  onMarkerSelect,
  formatValue,
  isDisabled = false,
  label,
  xstyle,
}: TimelineScrubberProps): ReactNode {
  const sliderRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);
  const pendingMarkerRef = useRef<PendingMarkerSelection | null>(null);
  const lastEmittedRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max >= safeMin ? max : safeMin;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const span = safeMax - safeMin;
  const clampedValue = clamp(Number.isFinite(value) ? value : safeMin, safeMin, safeMax);
  const progressPercent = span > 0 ? fractionOf(clampedValue, { min: safeMin, max: safeMax }) * 100 : 0;
  const valueText = formatValue === undefined ? undefined : formatValue(clampedValue);

  const validMarkers: ReadonlyArray<ResolvedMarker> =
    markers === undefined
      ? []
      : markers
          .filter((marker) => Number.isFinite(marker.position))
          .map((marker) => ({ marker, position: clamp(marker.position, safeMin, safeMax) }));

  function valueFromClientX(clientX: number): number {
    if (span <= 0) {
      return safeMin;
    }

    const rect = railRef.current?.getBoundingClientRect();

    if (rect === undefined || rect.width <= 0) {
      return clampedValue;
    }

    const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
    const raw = valueAt(fraction, { min: safeMin, max: safeMax });

    return snapScrubValue(raw, { min: safeMin, max: safeMax, step: safeStep });
  }

  function emitScrubValue(nextValue: number): void {
    if (lastEmittedRef.current === nextValue) {
      return;
    }

    lastEmittedRef.current = nextValue;

    onValueChange(nextValue);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (isDisabled || event.button !== 0 || span <= 0) {
      return;
    }

    capturePointer(event.currentTarget, event.pointerId);

    activePointerIdRef.current = event.pointerId;
    lastEmittedRef.current = null;

    const pressedMarker = findPressedMarker(event.target, validMarkers);

    if (pressedMarker !== undefined) {
      event.preventDefault();
      sliderRef.current?.focus({ preventScroll: true });

      isScrubbingRef.current = false;

      pendingMarkerRef.current = {
        marker: pressedMarker.marker,
        position: pressedMarker.position,
        startClientX: event.clientX,
        startClientY: event.clientY,
      };

      return;
    }

    pendingMarkerRef.current = null;
    isScrubbingRef.current = true;

    setIsDragging(true);
    onScrubStart?.();
    emitScrubValue(valueFromClientX(event.clientX));
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (isDisabled || activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const pendingMarker = pendingMarkerRef.current;

    if (pendingMarker !== null) {
      const deltaX = event.clientX - pendingMarker.startClientX;
      const deltaY = event.clientY - pendingMarker.startClientY;

      if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PIXELS) {
        return;
      }

      pendingMarkerRef.current = null;
      isScrubbingRef.current = true;

      setIsDragging(true);
      onScrubStart?.();
    }

    if (isScrubbingRef.current) {
      emitScrubValue(valueFromClientX(event.clientX));
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const pendingMarker = pendingMarkerRef.current;
    const isActiveScrub = isScrubbingRef.current;

    activePointerIdRef.current = null;
    pendingMarkerRef.current = null;
    isScrubbingRef.current = false;
    lastEmittedRef.current = null;

    releasePointer(event.currentTarget, event.pointerId);

    if (pendingMarker !== null && !isDisabled) {
      onValueChange(pendingMarker.position);
      onMarkerSelect?.(pendingMarker.marker);

      return;
    }

    if (isActiveScrub) {
      setIsDragging(false);
      onScrubEnd?.();
    }
  }

  function handlePointerCancel(event: PointerEvent<HTMLDivElement>): void {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const isActiveScrub = isScrubbingRef.current;

    activePointerIdRef.current = null;
    pendingMarkerRef.current = null;
    isScrubbingRef.current = false;
    lastEmittedRef.current = null;

    releasePointer(event.currentTarget, event.pointerId);

    if (isActiveScrub) {
      setIsDragging(false);
      onScrubEnd?.();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (isDisabled || event.ctrlKey || event.metaKey) {
      return;
    }

    const move = stepFromKey(event.nativeEvent);

    if (move === null) {
      return;
    }

    event.preventDefault();

    if (move.bound === 'min') {
      if (clampedValue !== safeMin) {
        onValueChange(safeMin);
      }

      return;
    }

    if (move.bound === 'max') {
      if (clampedValue !== safeMax) {
        onValueChange(safeMax);
      }

      return;
    }

    const largeStep = Math.max(safeStep, span * LARGE_STEP_RATIO);
    const range = { min: safeMin, max: safeMax, step: safeStep, largeStep };
    const stepped = clamp(stepBy(clampedValue, move, range), safeMin, safeMax);

    const shouldReachMaxOnLargeStep =
      move.direction > 0 && move.size === 'large' && clampedValue + largeStep >= safeMax;

    const shouldReachMaxPastGrid = move.direction > 0 && stepped <= clampedValue && clampedValue < safeMax;
    const nextValue = shouldReachMaxOnLargeStep || shouldReachMaxPastGrid ? safeMax : stepped;

    if (nextValue !== clampedValue) {
      onValueChange(nextValue);
    }
  }

  const isThumbHovered = isHovered && !isDisabled && !isDragging;

  return (
    <div
      data-disabled={isDisabled ? '' : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      {...stylex.props(styles.root, xstyle)}
    >
      <div
        ref={sliderRef}
        role="slider"
        tabIndex={isDisabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={clampedValue}
        aria-valuetext={valueText}
        aria-disabled={isDisabled || undefined}
        data-disabled={isDisabled ? '' : undefined}
        data-dragging={isDragging ? '' : undefined}
        onKeyDown={handleKeyDown}
        {...stylex.props(styles.slider)}
      >
        <div ref={railRef} {...stylex.props(styles.rail)}>
          <div {...stylex.props(styles.fill, styles.fillWidth(`${progressPercent}%`))} />
          <div
            aria-hidden
            {...stylex.props(
              styles.thumb,
              styles.insetOffset(`${progressPercent}%`),
              isThumbHovered && styles.thumbHover,
              isDragging && styles.thumbDragging,
            )}
          />
        </div>
      </div>
      {validMarkers.length > 0 && (
        <div {...stylex.props(styles.markersLayer)}>
          {validMarkers.map(({ marker, position }) => {
            const markerPercent = span > 0 ? fractionOf(position, { min: safeMin, max: safeMax }) * 100 : 0;
            const tone: TimelineMarkerTone = marker.tone ?? 'neutral';

            return (
              <button
                key={marker.id}
                type="button"
                tabIndex={-1}
                data-marker-id={marker.id}
                aria-label={marker.label}
                title={marker.label}
                disabled={isDisabled}
                onClick={(event) => {
                  if (isDisabled || span <= 0 || event.detail !== 0) {
                    return;
                  }

                  onValueChange(position);
                  onMarkerSelect?.(marker);
                }}
                {...stylex.props(styles.markerButton, styles.insetOffset(`${markerPercent}%`))}
              >
                <span aria-hidden {...stylex.props(styles.markerPip, markerToneStyles[tone])} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
