import * as stylex from '@stylexjs/stylex';
import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../core/src/index.ts';
import { colors, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { AsyncRegion } from './async-region.tsx';
import { EmptyState } from './feedback.tsx';

const styles = stylex.create({
  staleContainer: { display: 'flex', flexDirection: 'column', gap: spacing.sm, minWidth: 0 },
  staleBanner: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingBlock: spacing.xs,
    paddingInline: spacing.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.danger,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  staleMessage: { display: 'inline-flex', alignItems: 'center', gap: spacing.xs, minWidth: 0 },
  staleIcon: { flexShrink: 0, color: colors.danger },
});

/**
 * Canonical async read contract shared across charts, diagrams, metrics, record views, and collections. Forces explicit
 * handling of pending and failed reads so surfaces never flash empty copy while loading or on error.
 */
export type ReadState<Data> =
  | { readonly status: 'pending'; readonly data?: Data | undefined }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly onRetry?: (() => void) | undefined;
      readonly data?: Data | undefined;
    }
  | { readonly status: 'ready'; readonly data: Data };

/** Transforms the data inside a `ReadState` while preserving pending/failed metadata and retry handlers. */
export function mapReadState<Input, Output>(
  read: ReadState<Input>,
  transform: (data: Input) => Output,
): ReadState<Output> {
  if (read.status === 'ready') {
    return { status: 'ready', data: transform(read.data) };
  }

  if (read.status === 'pending') {
    return read.data === undefined ? { status: 'pending' } : { status: 'pending', data: transform(read.data) };
  }

  return {
    status: 'failed',
    message: read.message,
    ...(read.onRetry !== undefined && { onRetry: read.onRetry }),
    ...(read.data !== undefined && { data: transform(read.data) }),
  };
}

/**
 * Combines a pair of independent reads into one `ReadState`. Surfaces any failure with a combined retry handler, stays
 * pending until both values have loaded, and preserves stale paired data during refreshes.
 */
export function combineReadStates<First, Second>(
  first: ReadState<First>,
  second: ReadState<Second>,
): ReadState<readonly [First, Second]> {
  const pairedData: readonly [First, Second] | undefined =
    first.data !== undefined && second.data !== undefined ? [first.data, second.data] : undefined;

  if (first.status === 'failed' || second.status === 'failed') {
    const message = first.status === 'failed' ? first.message : second.status === 'failed' ? second.message : '';
    const firstRetry = first.status === 'failed' ? first.onRetry : undefined;
    const secondRetry = second.status === 'failed' ? second.onRetry : undefined;
    const hasRetry = firstRetry !== undefined || secondRetry !== undefined;

    return {
      status: 'failed',
      message,
      ...(hasRetry && {
        onRetry: () => {
          firstRetry?.();
          secondRetry?.();
        },
      }),
      ...(pairedData !== undefined && { data: pairedData }),
    };
  }

  if (first.status === 'ready' && second.status === 'ready') {
    return { status: 'ready', data: [first.data, second.data] };
  }

  return pairedData === undefined ? { status: 'pending' } : { status: 'pending', data: pairedData };
}

export type ReadViewProps<Data> = {
  readonly label: string;
  readonly read: ReadState<Data>;
  readonly placeholder: ReactNode;
  readonly errorTitle?: string | undefined;
  readonly retryLabel?: string | undefined;
  readonly render: (data: Data) => ReactNode;
};

/**
 * Renders a geometry-preserving loading placeholder while pending, an inline error with Retry on failure, and the ready
 * surface only when authorized data is present. When a refresh fails while stale data is visible, shows a non-blocking
 * inline failure notice with Retry instead of dropping the error silently.
 */
export function ReadView<Data>({
  label,
  read,
  placeholder,
  errorTitle = 'Could not load data',
  retryLabel = 'Retry',
  render,
}: ReadViewProps<Data>): ReactNode {
  const hasData = read.data !== undefined;

  if (!hasData && read.status === 'pending') {
    return <AsyncRegion label={label} state="pending" placeholder={placeholder} />;
  }

  if (!hasData && read.status === 'failed') {
    return (
      <AsyncRegion label={label} state="failed" placeholder={placeholder}>
        <EmptyState
          title={errorTitle}
          action={
            read.onRetry === undefined ? undefined : (
              <Button variant="outline" density="compact" onClick={() => read.onRetry?.()}>
                {retryLabel}
              </Button>
            )
          }
        >
          {read.message}
        </EmptyState>
      </AsyncRegion>
    );
  }

  const content = read.data === undefined ? null : render(read.data);

  if (read.status === 'failed') {
    return (
      <AsyncRegion label={label} state="ready" isRefreshing={false} placeholder={placeholder}>
        <div {...stylex.props(styles.staleContainer)}>
          <div role="alert" {...stylex.props(styles.staleBanner)}>
            <span {...stylex.props(styles.staleMessage)}>
              <CircleAlert size={14} aria-hidden {...stylex.props(styles.staleIcon)} />
              <span>{read.message}</span>
            </span>
            {read.onRetry !== undefined && (
              <Button variant="outline" density="compact" onClick={() => read.onRetry?.()}>
                {retryLabel}
              </Button>
            )}
          </div>
          {content}
        </div>
      </AsyncRegion>
    );
  }

  return (
    <AsyncRegion label={label} state="ready" isRefreshing={read.status === 'pending'} placeholder={placeholder}>
      {content}
    </AsyncRegion>
  );
}
