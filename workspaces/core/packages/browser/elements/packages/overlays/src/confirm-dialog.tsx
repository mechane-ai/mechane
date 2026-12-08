import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { controlStyles } from '../../foundations/src/control-styles.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { AlertDialog } from './alert-dialog.tsx';

const styles = stylex.create({
  body: { display: 'grid', gap: spacing.md, minWidth: 0 },
  matchField: { display: 'grid', gap: spacing.xs, minWidth: 0 },
  matchLabel: {
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  code: { fontFamily: typography.monoFamily, fontWeight: typography.strongWeight },
  actions: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  cancelButton: {
    'backgroundColor': colors.surface,
    'color': colors.ink,
    'cursor': 'pointer',
    ':hover': { backgroundColor: { [conditions.hoverPointer]: colors.canvas } },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  confirmNeutral: {
    'borderColor': colors.accent,
    'backgroundColor': colors.accent,
    'color': colors.inverse,
    'cursor': 'pointer',
    ':disabled': { opacity: 0.5, cursor: 'not-allowed' },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  confirmDanger: {
    'borderColor': colors.danger,
    'backgroundColor': colors.danger,
    'color': colors.inverse,
    'cursor': 'pointer',
    ':disabled': { opacity: 0.5, cursor: 'not-allowed' },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  input: { borderRadius: radii.sm },
});

export type ConfirmDialogProps = {
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly title: string;
  readonly description: ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel?: string | undefined;
  readonly tone?: 'neutral' | 'danger' | undefined;
  /** When set, the user must type this exact string to unlock confirmation. */
  readonly requireTypedMatch?: string | undefined;
  readonly isPending?: boolean | undefined;
  readonly onConfirm: () => void;
};

/**
 * Closed declarative confirmation dialog. Guarantees a clear title, description, cancel escape, optional typed-match
 * safety gate, and accessible focus trapping without compound boilerplate.
 */
export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'neutral',
  requireTypedMatch,
  isPending = false,
  onConfirm,
}: ConfirmDialogProps): ReactNode {
  const [typedValue, setTypedValue] = useState('');
  const isMatchSatisfied = requireTypedMatch === undefined || typedValue === requireTypedMatch;
  const isConfirmDisabled = isPending || !isMatchSatisfied;

  return (
    <AlertDialog.Root
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setTypedValue('');
        }

        onOpenChange(nextOpen);
      }}
    >
      <AlertDialog.Backdrop />
      <AlertDialog.Popup>
        <div {...stylex.props(styles.body)}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          {requireTypedMatch !== undefined && (
            <label {...stylex.props(styles.matchField)}>
              <span {...stylex.props(styles.matchLabel)}>
                Type <code {...stylex.props(styles.code)}>{requireTypedMatch}</code> to confirm
              </span>
              <input
                type="text"
                value={typedValue}
                onChange={(event) => setTypedValue(event.currentTarget.value)}
                autoComplete="off"
                spellCheck={false}
                {...stylex.props(
                  controlStyles.base,
                  controlStyles.field,
                  controlStyles.singleLineField,
                  controlStyles.textFieldState,
                  styles.input,
                )}
              />
            </label>
          )}
          <div {...stylex.props(styles.actions)}>
            <AlertDialog.Close
              type="button"
              disabled={isPending}
              {...stylex.props(controlStyles.base, controlStyles.button, styles.cancelButton)}
            >
              {cancelLabel}
            </AlertDialog.Close>
            <button
              type="button"
              disabled={isConfirmDisabled}
              onClick={() => {
                if (isConfirmDisabled) {
                  return;
                }

                setTypedValue('');
                onConfirm();
              }}
              {...stylex.props(
                controlStyles.base,
                controlStyles.button,
                tone === 'danger' ? styles.confirmDanger : styles.confirmNeutral,
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </AlertDialog.Popup>
    </AlertDialog.Root>
  );
}
