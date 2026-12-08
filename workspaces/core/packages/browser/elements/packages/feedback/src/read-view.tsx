import type { ReactNode } from 'react';
import { Button } from '../../core/src/index.ts';
import { AsyncRegion } from './async-region.tsx';
import { EmptyState } from './feedback.tsx';

/**
 * Canonical async read contract shared across charts, diagrams, metrics, and collections. Forces explicit handling of
 * pending and failed reads so surfaces never flash empty copy while loading or on error.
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
 * surface only when authorized data is present (retaining usable data across background refreshes).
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

  return (
    <AsyncRegion label={label} state="ready" isRefreshing={read.status === 'pending'} placeholder={placeholder}>
      {read.data === undefined ? null : render(read.data)}
    </AsyncRegion>
  );
}
