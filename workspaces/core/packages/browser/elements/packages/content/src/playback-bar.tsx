import * as stylex from '@stylexjs/stylex';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton, Text } from '../../core/src/index.ts';
import type { ControlDensity } from '../../core/src/index.ts';
import { SelectControl } from '../../forms/src/index.ts';
import type { SelectOption } from '../../forms/src/index.ts';
import { colors, radii, spacing } from '../../foundations/src/tokens.stylex.ts';

const DEFAULT_SPEEDS: ReadonlyArray<number> = [0.25, 0.5, 1, 2, 4];
const ICON_SIZE = 16;

export type PlaybackBarProps = {
  readonly isPlaying: boolean;
  readonly onPlayingChange: (isPlaying: boolean) => void;
  readonly onStepBackward?: () => void;
  readonly onStepForward?: () => void;
  readonly speed?: number;
  readonly speeds?: ReadonlyArray<number>;
  readonly onSpeedChange?: (speed: number) => void;
  readonly readout?: string;
  readonly actions?: ReactNode;
  readonly density?: ControlDensity;
  readonly isDisabled?: boolean;
  readonly playLabel?: string;
  readonly pauseLabel?: string;
};

const styles = stylex.create({
  bar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    minWidth: 0,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
  },
  standardBar: { columnGap: spacing.sm, rowGap: spacing.xs, paddingBlock: spacing.xs, paddingInline: spacing.sm },
  compactBar: { columnGap: spacing.xs, rowGap: spacing.xs, paddingBlock: spacing.xxs, paddingInline: spacing.xs },
  controls: { display: 'flex', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
  readout: {
    display: 'inline-flex',
    alignItems: 'center',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    paddingInline: spacing.xs,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginInlineStart: 'auto',
    minWidth: 0,
  },
});

const barDensityStyles = { standard: styles.standardBar, compact: styles.compactBar } satisfies Record<
  ControlDensity,
  stylex.StyleXStyles
>;

function buildSpeedOptions(speeds: ReadonlyArray<number>, currentSpeed: number): ReadonlyArray<SelectOption<string>> {
  const unique = new Set<number>(speeds);

  if (Number.isFinite(currentSpeed)) {
    unique.add(currentSpeed);
  }

  return Array.from(unique)
    .toSorted((left, right) => left - right)
    .map((option) => ({ value: String(option), label: `${option}x` }));
}

/**
 * Horizontal transport control bar composing play/pause, optional step buttons, a speed selector, a tabular readout,
 * and trailing actions. Leaves playback clocks, frame advancement, and media state to the consuming application.
 */
export function PlaybackBar({
  isPlaying,
  onPlayingChange,
  onStepBackward,
  onStepForward,
  speed,
  speeds = DEFAULT_SPEEDS,
  onSpeedChange,
  readout,
  actions,
  density = 'standard',
  isDisabled = false,
  playLabel = 'Play',
  pauseLabel = 'Pause',
}: PlaybackBarProps): ReactNode {
  const hasSpeedControl = speed !== undefined && onSpeedChange !== undefined;
  const hasActions = actions !== undefined && actions !== null;
  const speedOptions = hasSpeedControl ? buildSpeedOptions(speeds, speed) : [];

  return (
    <div role="group" aria-label="Playback controls" {...stylex.props(styles.bar, barDensityStyles[density])}>
      <div {...stylex.props(styles.controls)}>
        {onStepBackward !== undefined && (
          <IconButton
            variant="ghost"
            density={density}
            aria-label="Step backward"
            disabled={isDisabled}
            onClick={onStepBackward}
          >
            <SkipBack size={ICON_SIZE} />
          </IconButton>
        )}
        <IconButton
          variant="outline"
          density={density}
          aria-label={isPlaying ? pauseLabel : playLabel}
          disabled={isDisabled}
          onClick={() => onPlayingChange(!isPlaying)}
        >
          {isPlaying ? <Pause size={ICON_SIZE} /> : <Play size={ICON_SIZE} />}
        </IconButton>
        {onStepForward !== undefined && (
          <IconButton
            variant="ghost"
            density={density}
            aria-label="Step forward"
            disabled={isDisabled}
            onClick={onStepForward}
          >
            <SkipForward size={ICON_SIZE} />
          </IconButton>
        )}
      </div>
      {hasSpeedControl && (
        <SelectControl
          label="Playback speed"
          density={density}
          disabled={isDisabled}
          items={speedOptions}
          value={String(speed)}
          onValueChange={(nextValue) => {
            if (nextValue === null) {
              return;
            }

            const parsed = Number(nextValue);

            if (Number.isFinite(parsed)) {
              onSpeedChange(parsed);
            }
          }}
        />
      )}
      {readout !== undefined && (
        <span {...stylex.props(styles.readout)}>
          <Text variant="mono" tone="muted">
            {readout}
          </Text>
        </span>
      )}
      {hasActions && <div {...stylex.props(styles.actions)}>{actions}</div>}
    </div>
  );
}
