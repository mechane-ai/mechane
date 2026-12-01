import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, typography } from '../../foundations/src/tokens.stylex.ts';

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

const SWATCH_RADIUS = 2;

const styles = stylex.create({
  group: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: controls.compactGap },
  chip: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': controls.compactGap,
    'boxSizing': 'border-box',
    'height': controls.compactHeight,
    'paddingInline': controls.compactPaddingInline,
    'borderRadius': radii.sm,
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderColor': colors.line,
    'backgroundColor': colors.surface,
    'color': colors.ink,
    'fontFamily': typography.fontFamily,
    'fontWeight': typography.regularWeight,
    'fontSize': typography.captionSize,
    'lineHeight': typography.captionLineHeight,
    'WebkitFontSmoothing': 'antialiased',
    'whiteSpace': 'nowrap',
    'cursor': 'pointer',
    'outlineStyle': 'none',
    ':hover': { backgroundColor: { [conditions.hoverPointer]: colors.canvas } },
    ':active': { backgroundColor: colors.line },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  chipSelected: {
    'backgroundColor': colors.ink,
    'borderColor': colors.ink,
    'color': colors.inverse,
    ':hover': {
      backgroundColor: { [conditions.hoverPointer]: colors.inkHover },
      borderColor: { [conditions.hoverPointer]: colors.inkHover },
    },
    ':active': { backgroundColor: colors.inkHover, borderColor: colors.inkHover },
  },
  swatch: (color: string) => ({
    display: 'inline-block',
    width: 7,
    height: 7,
    borderRadius: SWATCH_RADIUS,
    backgroundColor: color,
    flexShrink: 0,
  }),
  count: { color: colors.muted, fontVariantNumeric: 'tabular-nums' },
  countSelected: { color: colors.inverse, opacity: 0.72 },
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
            {option.count !== undefined && (
              <span {...stylex.props(styles.count, isSelected && styles.countSelected)}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
