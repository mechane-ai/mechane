import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

/** One selectable category or facet chip inside `FilterChips`. */
export type FilterChipOption = {
  readonly id: string;
  readonly label: string;
  readonly color?: string | undefined;
  readonly count?: number | undefined;
};

/** Props for a single-select toggle-chip bar for filtering categories or facets. */
export type FilterChipsProps = {
  readonly label: string;
  readonly options: ReadonlyArray<FilterChipOption>;
  readonly value: string | null;
  readonly onValueChange: (value: string | null) => void;
  readonly allLabel?: string | undefined;
};

const CHIP_HEIGHT = 26;
const SWATCH_SIZE = 6;
const SWATCH_RADIUS = 1.5;

const styles = stylex.create({
  group: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: controls.compactGap, minWidth: 0 },
  chip: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': controls.compactGap,
    'boxSizing': 'border-box',
    'height': CHIP_HEIGHT,
    'paddingInline': spacing.sm,
    'borderRadius': radii.sm,
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderColor': 'transparent',
    'backgroundColor': 'transparent',
    'color': colors.muted,
    'fontFamily': typography.fontFamily,
    'fontWeight': typography.regularWeight,
    'fontSize': typography.captionSize,
    'lineHeight': typography.captionLineHeight,
    'WebkitFontSmoothing': 'antialiased',
    'whiteSpace': 'nowrap',
    'cursor': 'pointer',
    'outlineStyle': 'none',
    ':hover': {
      backgroundColor: { [conditions.hoverPointer]: colors.canvas },
      color: { [conditions.hoverPointer]: colors.ink },
    },
    ':active': { backgroundColor: colors.line, color: colors.ink },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  chipSelected: {
    'backgroundColor': colors.canvas,
    'borderColor': colors.line,
    'color': colors.ink,
    'fontWeight': typography.mediumWeight,
    ':hover': {
      backgroundColor: { [conditions.hoverPointer]: colors.canvas },
      borderColor: { [conditions.hoverPointer]: colors.line },
      color: { [conditions.hoverPointer]: colors.ink },
    },
    ':active': { backgroundColor: colors.line, borderColor: colors.line, color: colors.ink },
  },
  swatch: (color: string) => ({
    display: 'inline-block',
    width: SWATCH_SIZE,
    height: SWATCH_SIZE,
    borderRadius: SWATCH_RADIUS,
    backgroundColor: color,
    flexShrink: 0,
  }),
  count: { color: colors.muted, fontWeight: typography.regularWeight, fontVariantNumeric: 'tabular-nums' },
});

/**
 * A crisp toggle-chip bar for filtering categories or facets. Clicking the active chip toggles back to `null` ("All"),
 * and passing `allLabel` renders a dedicated reset chip at the start of the group.
 */
export function FilterChips({ label, options, value, onValueChange, allLabel }: FilterChipsProps): ReactNode {
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.group)}>
      {allLabel !== undefined && (
        <button
          type="button"
          aria-pressed={value === null}
          onClick={() => onValueChange(null)}
          {...stylex.props(styles.chip, value === null && styles.chipSelected)}
        >
          <span>{allLabel}</span>
        </button>
      )}
      {options.map((option) => {
        const isSelected = value === option.id;

        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onValueChange(isSelected ? null : option.id)}
            {...stylex.props(styles.chip, isSelected && styles.chipSelected)}
          >
            {option.color !== undefined && <span aria-hidden {...stylex.props(styles.swatch(option.color))} />}
            <span>{option.label}</span>
            {option.count !== undefined && <span {...stylex.props(styles.count)}>{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
