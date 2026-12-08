import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { Button, Status } from '../../core/src/index.ts';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

/**
 * Live-data freshness indicator replacing manual Refresh buttons. `onRetry` is type-impossible while data is live or
 * syncing, and required only when data is stale or offline.
 */
export type FreshnessState =
  | { readonly state: 'live'; readonly label?: string | undefined }
  | { readonly state: 'syncing'; readonly label?: string | undefined }
  | { readonly state: 'reconnecting'; readonly attempt?: number | undefined; readonly label?: string | undefined }
  | {
      readonly state: 'stale';
      readonly message: string;
      readonly onRetry: () => void;
      readonly retryLabel?: string | undefined;
    }
  | {
      readonly state: 'offline';
      readonly message: string;
      readonly onRetry: () => void;
      readonly retryLabel?: string | undefined;
    };

const styles = stylex.create({
  root: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.xs,
    color: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
});

export type FreshnessProps = { readonly state: FreshnessState };

/** Quiet live-freshness indicator for page headers. Only surfaces an explicit Retry action when stale or offline. */
export function Freshness({ state }: FreshnessProps): ReactNode {
  switch (state.state) {
    case 'live':
      return (
        <span {...stylex.props(styles.root)}>
          <Status tone="positive">{state.label ?? 'Live'}</Status>
        </span>
      );
    case 'syncing':
      return (
        <span {...stylex.props(styles.root)}>
          <Status tone="neutral">{state.label ?? 'Syncing'}</Status>
        </span>
      );
    case 'reconnecting': {
      const text = state.label ?? (state.attempt === undefined ? 'Reconnecting' : `Reconnecting (${state.attempt})`);

      return (
        <span {...stylex.props(styles.root)}>
          <Status tone="warning">{text}</Status>
        </span>
      );
    }
    case 'stale':
      return (
        <span {...stylex.props(styles.root)} title={state.message}>
          <Status tone="warning">Stale</Status>
          <Button variant="outline" density="compact" onClick={() => state.onRetry()}>
            {state.retryLabel ?? 'Retry'}
          </Button>
        </span>
      );
    case 'offline':
      return (
        <span {...stylex.props(styles.root)} title={state.message}>
          <Status tone="negative">Offline</Status>
          <Button variant="outline" density="compact" onClick={() => state.onRetry()}>
            {state.retryLabel ?? 'Retry'}
          </Button>
        </span>
      );
  }
}
