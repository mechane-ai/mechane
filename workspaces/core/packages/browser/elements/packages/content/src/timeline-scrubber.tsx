import * as stylex from '@stylexjs/stylex';
import { createChange, definePrimitive, isRTL } from '@ui-sdk/core';
import type { ChangeDetails } from '@ui-sdk/core';
import { clamp, fractionOf, maxOnGrid, scrubTo, stepBy, stepFromKey, valueAt } from '@ui-sdk/core/number';
import { usePart, usePrimitive } from '@ui-sdk/react/primitive';
import { useMemo, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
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

/** Why the timeline position changed: pointer scrubbing, keyboard stepping, marker navigation, or a call. */
export type TimelineScrubberChangeDetails = ChangeDetails<'scrub' | 'step-key' | 'marker' | 'imperative'>;

export type TimelineScrubberProps = {
  /** An optional background plot covering the same linear domain as the scrub rail. */
  readonly backdrop?: ReactNode;
  readonly value: number;
  readonly max: number;
  readonly min?: number;
  readonly step?: number;
  readonly onValueChange: (value: number, details?: TimelineScrubberChangeDetails) => void;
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

type TimelineScrubberMarkerSummary = {
  readonly id: string;
  readonly position: number;
  readonly label: string;
  readonly tone: TimelineMarkerTone;
};

type PendingMarkerSelection = {
  readonly marker: TimelineMarker;
  readonly position: number;
  readonly startClientX: number;
  readonly startClientY: number;
};

type ScrubRange = { readonly min: number; readonly max: number; readonly step: number };

type TimelineScrubberPrimitiveOptions = {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly markers: ReadonlyArray<ResolvedMarker>;
  readonly markerSummaries: ReadonlyArray<TimelineScrubberMarkerSummary>;
  readonly isDisabled: boolean;
  readonly isDragging: boolean;
  readonly valueText: string | undefined;
  readonly onValueChange: (value: number, details: TimelineScrubberChangeDetails) => void;
  readonly onMarkerSelect: ((marker: TimelineMarker) => void) | undefined;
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

const SCRUBBER_KEYS = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  '[',
  ']',
  'Enter',
  ' ',
] as const;

const markerSelectKeys: ReadonlySet<string> = new Set(['Enter', ' ']);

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
  backdrop: { position: 'relative', height: 56, pointerEvents: 'none' },
  playhead: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: colors.ink },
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
  railArea: { position: 'relative' },
  markersLayer: {
    position: 'absolute',
    insetBlock: 0,
    insetInline: 0,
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
  container: HTMLElement,
  markers: ReadonlyArray<ResolvedMarker>,
): ResolvedMarker | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }

  const markerElement = target.closest('[data-marker-id]');

  if (!(markerElement instanceof HTMLElement) || !container.contains(markerElement)) {
    return undefined;
  }

  const markerId = markerElement.dataset['markerId'];

  if (markerId === undefined) {
    return undefined;
  }

  return markers.find((entry) => entry.marker.id === markerId);
}

function snapScrubValue(raw: number, range: ScrubRange): number {
  const gridMax = maxOnGrid(range);

  if (gridMax < range.max && raw >= (gridMax + range.max) / 2) {
    return range.max;
  }

  return clamp(scrubTo(raw, range).value, range.min, range.max);
}

function findMatchingMarker(
  currentValue: number,
  sortedMarkers: ReadonlyArray<ResolvedMarker>,
  step: number,
): ResolvedMarker | undefined {
  const tolerance = step / 2;
  let best: ResolvedMarker | undefined = undefined;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const entry of sortedMarkers) {
    const distance = Math.abs(entry.position - currentValue);

    if (distance <= tolerance && distance < bestDistance) {
      best = entry;
      bestDistance = distance;
    }
  }

  return best;
}

function findAdjacentMarker(
  currentValue: number,
  sortedMarkers: ReadonlyArray<ResolvedMarker>,
  direction: -1 | 1,
): ResolvedMarker | undefined {
  if (direction > 0) {
    return sortedMarkers.find((entry) => entry.position > currentValue);
  }

  for (let index = sortedMarkers.length - 1; index >= 0; index -= 1) {
    const entry = sortedMarkers[index];

    if (entry !== undefined && entry.position < currentValue) {
      return entry;
    }
  }

  return undefined;
}

function markerJumpDirection(event: KeyboardEvent, el?: HTMLElement): -1 | 1 | 0 {
  if (!event.altKey && event.key === '[') {
    return -1;
  }

  if (!event.altKey && event.key === ']') {
    return 1;
  }

  if (event.altKey && !event.shiftKey) {
    const isRtl = el !== undefined && isRTL(el);

    if (event.key === 'ArrowLeft') {
      return isRtl ? 1 : -1;
    }

    if (event.key === 'ArrowRight') {
      return isRtl ? -1 : 1;
    }
  }

  return 0;
}

function scrubberState(options: TimelineScrubberPrimitiveOptions) {
  return {
    value: options.value,
    min: options.min,
    max: options.max,
    step: options.step,
    markers: options.markerSummaries,
    disabled: options.isDisabled,
    isDragging: options.isDragging,
    valueText: options.valueText,
  };
}

const timelineScrubber = definePrimitive({
  name: 'timeline-scrubber',
  options: {
    value: 'number',
    min: 'number',
    max: 'number',
    step: 'number',
    markers: 'value',
    markerSummaries: 'value',
    isDisabled: 'boolean',
    isDragging: 'boolean',
    valueText: 'string',
    onValueChange: 'callback',
    onMarkerSelect: 'callback',
  },
  controlled: ['value', 'min', 'max', 'markers'],
  state: scrubberState,
  sync: scrubberState,
  api: (context) => {
    const { store } = context;
    const change = createChange(context);

    return {
      scrub(nextValue: number, event: Event): boolean {
        return change('value', nextValue, { reason: 'scrub', event });
      },
      activateMarker(marker: TimelineMarker, position: number, event: Event): void {
        change('value', position, { reason: 'marker', event });
        context.options().onMarkerSelect?.(marker);
      },
      /** Sets the scrubber value within `[min, max]`, snapping to the step grid or non-grid `max`. */
      setValue(value: unknown): boolean {
        const { isDisabled, min, max, step } = context.options();

        if (isDisabled) {
          throw new Error('Timeline scrubber is disabled.');
        }

        const next = Number(value);

        if (!Number.isFinite(next) || next < min || next > max) {
          throw new Error(`Give a number between ${min} and ${max}.`);
        }

        const snapped = max > min ? snapScrubValue(next, { min, max, step }) : min;

        return change('value', snapped, { reason: 'imperative' });
      },
      /** Jumps to a marker by its `id` or visible `label` and invokes `onMarkerSelect`. */
      selectMarker(markerId: unknown): boolean {
        const { isDisabled, markers, onMarkerSelect } = context.options();

        if (isDisabled) {
          throw new Error('Timeline scrubber is disabled.');
        }

        if (typeof markerId !== 'string' || markerId.length === 0) {
          throw new TypeError('Give a marker id or label.');
        }

        const match =
          markers.find((entry) => entry.marker.id === markerId) ??
          markers.find((entry) => entry.marker.label === markerId);

        if (match === undefined) {
          throw new Error(`Unknown marker "${markerId}".`);
        }

        change('value', match.position, { reason: 'marker' });
        onMarkerSelect?.(match.marker);

        return true;
      },
      items() {
        return context.options().markerSummaries.map((marker) => ({ value: marker.id, label: marker.label }));
      },
      keydown(event: KeyboardEvent, el?: HTMLElement): void {
        const { isDisabled, min, max, step, markers, onMarkerSelect } = context.options();

        if (isDisabled || event.defaultPrevented) {
          return;
        }

        if (event.ctrlKey || event.metaKey) {
          return;
        }

        const currentValue = store.get().value;
        const jumpDirection = markerJumpDirection(event, el);

        if (jumpDirection !== 0 && markers.length > 0) {
          event.preventDefault();

          const targetMarker = findAdjacentMarker(currentValue, markers, jumpDirection);

          if (targetMarker !== undefined) {
            change('value', targetMarker.position, { reason: 'marker', event });
            onMarkerSelect?.(targetMarker.marker);
          }

          return;
        }

        if (!event.altKey && !event.shiftKey && markerSelectKeys.has(event.key)) {
          const matchingMarker = findMatchingMarker(currentValue, markers, step);

          if (matchingMarker !== undefined) {
            event.preventDefault();
            onMarkerSelect?.(matchingMarker.marker);
          }

          return;
        }

        const move = stepFromKey(event, el === undefined ? undefined : { dir: isRTL(el) ? 'rtl' : 'ltr' });

        if (move === null) {
          return;
        }

        event.preventDefault();

        if (move.bound === 'min') {
          change('value', min, { reason: 'step-key', event });

          return;
        }

        if (move.bound === 'max') {
          change('value', max, { reason: 'step-key', event });

          return;
        }

        const rangeSpan = max - min;
        const largeStep = Math.max(step, rangeSpan * LARGE_STEP_RATIO);
        const range = { min, max, step, largeStep };
        const stepped = clamp(stepBy(currentValue, move, range), min, max);

        const shouldReachMaxOnLargeStep =
          move.direction > 0 && move.size === 'large' && currentValue + largeStep >= max;

        const shouldReachMaxPastGrid = move.direction > 0 && stepped <= currentValue && currentValue < max;
        const nextValue = shouldReachMaxOnLargeStep || shouldReachMaxPastGrid ? max : stepped;

        change('value', nextValue, { reason: 'step-key', event });
      },
    };
  },
  slots: (slot) => ({
    root: slot({ attrs: (state) => ({ 'data-disabled': state.disabled ? '' : undefined }) }),
    slider: slot({
      role: 'slider',
      focus: (state) => (state.disabled ? { none: 'Disabled scrubber does not take focus.' } : 'tab-stop'),
      keys: [...SCRUBBER_KEYS],
      attrs: (state) => ({
        'tabindex': state.disabled ? '-1' : '0',
        'aria-valuemin': String(state.min),
        'aria-valuemax': String(state.max),
        'aria-valuenow': String(state.value),
        'aria-valuetext': state.valueText,
        'aria-disabled': state.disabled ? 'true' : undefined,
        'data-disabled': state.disabled ? '' : undefined,
        'data-dragging': state.isDragging ? '' : undefined,
      }),
      on: {
        keydown: (event, { api, el }) => {
          api.keydown(event, el);
        },
      },
    }),
  }),
  agent: { actions: ['setValue', 'selectMarker'], items: (api) => api.items() },
});

/**
 * Accessible horizontal scrub track for media or simulation timelines with optional clickable event markers. Supports
 * keyboard stepping, `[`/`]` and `Alt+Arrow` marker jumping, `Enter`/`Space` marker selection, pointer capture
 * dragging, and `@mechane-ai/elements/agent` inspection while leaving playback timing to the caller.
 */
export function TimelineScrubber({
  backdrop,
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
  const handledMarkerClickRef = useRef<string | null>(null);
  const lastEmittedRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max >= safeMin ? max : safeMin;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const span = safeMax - safeMin;
  const clampedValue = clamp(Number.isFinite(value) ? value : safeMin, safeMin, safeMax);
  const progressPercent = span > 0 ? fractionOf(clampedValue, { min: safeMin, max: safeMax }) * 100 : 0;

  const sortedMarkers = useMemo<ReadonlyArray<ResolvedMarker>>(() => {
    if (markers === undefined) {
      return [];
    }

    return markers
      .filter((marker) => Number.isFinite(marker.position))
      .map((marker) => ({ marker, position: clamp(marker.position, safeMin, safeMax) }))
      .toSorted((left, right) => left.position - right.position);
  }, [markers, safeMin, safeMax]);

  const markerSummaries = useMemo<ReadonlyArray<TimelineScrubberMarkerSummary>>(
    () =>
      sortedMarkers.map(({ marker, position }) => ({
        id: marker.id,
        position,
        label: marker.label,
        tone: marker.tone ?? 'neutral',
      })),
    [sortedMarkers],
  );

  const matchingMarker = findMatchingMarker(clampedValue, sortedMarkers, safeStep);
  const formattedValue = formatValue === undefined ? undefined : formatValue(clampedValue);

  const valueText =
    matchingMarker === undefined
      ? formattedValue
      : `${formattedValue ?? String(clampedValue)}, marker: ${matchingMarker.marker.label}`;

  const scrubber = usePrimitive(timelineScrubber, {
    value: clampedValue,
    min: safeMin,
    max: safeMax,
    step: safeStep,
    markers: sortedMarkers,
    markerSummaries,
    isDisabled,
    isDragging,
    valueText,
    onValueChange,
    onMarkerSelect,
  });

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

  function emitScrubValue(nextValue: number, event: Event): void {
    if (lastEmittedRef.current === nextValue) {
      return;
    }

    lastEmittedRef.current = nextValue;

    scrubber.api.scrub(nextValue, event);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (activePointerIdRef.current !== null) {
      return;
    }

    if (isDisabled || event.button !== 0 || span <= 0) {
      return;
    }

    event.preventDefault();
    sliderRef.current?.focus({ preventScroll: true });
    capturePointer(event.currentTarget, event.pointerId);

    activePointerIdRef.current = event.pointerId;
    lastEmittedRef.current = null;

    const pressedMarker = findPressedMarker(event.target, event.currentTarget, sortedMarkers);

    if (pressedMarker !== undefined) {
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
    emitScrubValue(valueFromClientX(event.clientX), event.nativeEvent);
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
      emitScrubValue(valueFromClientX(event.clientX), event.nativeEvent);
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
      const markerClickId = pendingMarker.marker.id;

      handledMarkerClickRef.current = markerClickId;

      queueMicrotask(() => {
        if (handledMarkerClickRef.current === markerClickId) {
          handledMarkerClickRef.current = null;
        }
      });

      scrubber.api.activateMarker(pendingMarker.marker, pendingMarker.position, event.nativeEvent);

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

  const isThumbHovered = isHovered && !isDisabled && !isDragging;

  const sliderElement = usePart(
    scrubber,
    'slider',
    {},
    {
      'ref': sliderRef,
      'aria-label': label,
      ...stylex.props(styles.slider),
      'children': (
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
      ),
    },
    'div',
  );

  return usePart(
    scrubber,
    'root',
    {},
    {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onLostPointerCapture: handlePointerCancel,
      onPointerEnter: () => setIsHovered(true),
      onPointerLeave: () => setIsHovered(false),
      ...stylex.props(styles.root, xstyle),
      children: (
        <>
          {backdrop !== undefined && (
            <div aria-hidden {...stylex.props(styles.backdrop)}>
              {backdrop}
              <span {...stylex.props(styles.playhead, styles.insetOffset(`${progressPercent}%`))} />
            </div>
          )}
          <div {...stylex.props(styles.railArea)}>
            {sliderElement}
            {sortedMarkers.length > 0 && (
              <div {...stylex.props(styles.markersLayer)}>
                {sortedMarkers.map(({ marker, position }) => {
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
                        if (handledMarkerClickRef.current === marker.id) {
                          handledMarkerClickRef.current = null;

                          return;
                        }

                        if (isDisabled || span <= 0) {
                          return;
                        }

                        scrubber.api.activateMarker(marker, position, event.nativeEvent);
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
        </>
      ),
    },
    'div',
  );
}
