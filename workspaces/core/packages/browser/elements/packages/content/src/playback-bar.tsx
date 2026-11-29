import * as stylex from '@stylexjs/stylex';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton, Text } from '../../core/src/index.ts';
import type { ControlDensity } from '../../core/src/index.ts';
import { SelectControl } from '../../forms/src/index.ts';
import type { SelectOption } from '../../forms/src/index.ts';
import type { PlacementStyle } from '../../foundations/src/style-composition.ts';
import { colors, radii, spacing } from '../../foundations/src/tokens.stylex.ts';
import { hasRenderableNode } from './has-renderable-node.ts';

const DEFAULT_SPEEDS: ReadonlyArray<number> = [0.25, 0.5, 1, 2, 4];
const DEFAULT_LABEL = 'Playback controls';
const ICON_SIZE = 16;

type PlaybackBarSpeedProps =
  | { readonly speed: number; readonly onSpeedChange: (speed: number) => void; readonly speeds?: ReadonlyArray<number> }
  | { readonly speed?: never; readonly onSpeedChange?: never; readonly speeds?: never };

export type PlaybackBarProps = PlaybackBarSpeedProps & {
  readonly isPlaying: boolean;
  readonly onPlayingChange: (isPlaying: boolean) => void;
  readonly onStepBackward?: () => void;
  readonly onStepForward?: () => void;
  readonly readout?: string;
  readonly actions?: ReactNode;
  readonly density?: ControlDensity;
  readonly isDisabled?: boolean;
  readonly playLabel?: string;
  readonly pauseLabel?: string;
  /** Accessible name applied to the playback control group. Defaults to `'Playback controls'`. */
  readonly label?: string;
  readonly xstyle?: PlacementStyle;
};

const styles = stylex.create({
  bar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    boxSizing: 'border-box',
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
    display: 'block',
    boxSizing: 'border-box',
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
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

function isPositiveFiniteSpeed(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function buildSpeedOptions(
  speeds: ReadonlyArray<number>,
  currentSpeed: number | undefined,
): ReadonlyArray<SelectOption<string>> {
  const unique = new Set<number>(speeds.filter((option) => isPositiveFiniteSpeed(option)));

  if (isPositiveFiniteSpeed(currentSpeed)) {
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
  label = DEFAULT_LABEL,
  xstyle,
}: PlaybackBarProps): ReactNode {
  const hasSpeedControl = onSpeedChange !== undefined;
  const hasActions = hasRenderableNode(actions);
  const validSpeed = isPositiveFiniteSpeed(speed) ? speed : undefined;
  const speedOptions = hasSpeedControl ? buildSpeedOptions(speeds, validSpeed) : [];
  const selectedSpeedValue = validSpeed === undefined ? null : String(validSpeed);
  const trimmedLabel = label.trim();
  const groupLabel = trimmedLabel.length > 0 ? trimmedLabel : DEFAULT_LABEL;

  return (
    <div role="group" aria-label={groupLabel} {...stylex.props(styles.bar, barDensityStyles[density], xstyle)}>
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
      {onSpeedChange !== undefined && speedOptions.length > 0 && (
        <SelectControl
          label="Playback speed"
          density={density}
          disabled={isDisabled}
          items={speedOptions}
          value={selectedSpeedValue}
          onValueChange={(nextValue) => {
            if (nextValue === null) {
              return;
            }

            const parsed = Number(nextValue);

            if (isPositiveFiniteSpeed(parsed)) {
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
