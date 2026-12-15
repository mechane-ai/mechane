import { ActionCallout, Button } from '@mechane-ai/elements';
import { EmptyState } from '@mechane-ai/elements/feedback';
import type { PageRead, ReadState } from '@mechane-ai/elements/feedback';
import { UnsafeAsyncRegion } from '@mechane-ai/elements/unsafe';
import { canRetainResult, problemMessage } from '@mechane/console-data';
import { useState } from 'react';
import type { ReactNode } from 'react';

type ReadFailure = {
  readonly kind: 'failed';
  readonly problem: unknown;
  readonly retry: () => void;
  readonly isRetrying: boolean;
};

type RefreshState = { readonly kind: 'idle' | 'pending' } | ReadFailure;

export type ResourceState<T> =
  | { readonly kind: 'pending' }
  | ReadFailure
  | { readonly kind: 'ready'; readonly value: T; readonly refresh: RefreshState };

export function pageRead<T>(state: ResourceState<T>, resourceKey: string): PageRead<T> {
  if (state.kind === 'pending') {
    return { status: 'pending', resourceKey };
  }

  if (state.kind === 'failed') {
    return {
      status: 'failed',
      resourceKey,
      message: problemMessage(state.problem),
      kind: canRetainResult(state.problem) ? 'retryable' : 'forbidden',
      onRetry: state.isRetrying ? undefined : state.retry,
    };
  }

  const { value: data, refresh } = state;

  switch (refresh.kind) {
    case 'idle':
      return { status: 'ready', resourceKey, data };
    case 'pending':
      return { status: 'pending', resourceKey, data };
    case 'failed':
      return {
        status: 'failed',
        resourceKey,
        data,
        message: `Showing the last result. ${problemMessage(refresh.problem)}`,
        onRetry: refresh.isRetrying ? undefined : refresh.retry,
      };
  }
}

/** Coordinate the first reveal, then let the table refresh its own results without remounting search or filters. */
export function useInitialPageRead<Data>(
  page: PageRead<Data>,
  content: ReadState<unknown> | undefined,
): PageRead<Data> {
  const [opened, setOpened] = useState<string>();
  const isWaiting = content?.status === 'pending' && content.data === undefined;

  if (opened !== page.resourceKey && page.status !== 'failed' && isWaiting) {
    return { status: 'pending', resourceKey: page.resourceKey };
  }

  if (opened !== page.resourceKey && page.data !== undefined) {
    setOpened(page.resourceKey);
  }

  return page;
}

type ResourceViewProps<T> = {
  readonly state: ResourceState<T>;
  readonly placeholder: ReactNode;
  readonly children: (value: T, notice: ReactNode) => ReactNode;
  readonly label?: string;
  readonly failure?: ReactNode;
};

function Retry({ failure, label }: { readonly failure: ReadFailure; readonly label: string }): ReactNode {
  return (
    <Button type="button" onClick={failure.retry} isPending={failure.isRetrying} pendingLabel="Retrying…">
      {label}
    </Button>
  );
}

export function ResourceView<T>({
  state,
  placeholder,
  children,
  failure,
  label = 'Loading content',
}: ResourceViewProps<T>): ReactNode {
  const region = { label, placeholder };

  if (state.kind === 'pending') {
    return (
      <UnsafeAsyncRegion
        reason="Reserve the exact embedded picker or workspace admission layout while waiting for its first result"
        {...region}
        state="pending"
        readState="cold"
      />
    );
  }

  if (state.kind === 'failed') {
    return (
      <UnsafeAsyncRegion
        reason="Initial embedded read failures need a local retry or the supplied navigation fallback"
        {...region}
        state="failed"
        readState="failed"
      >
        {failure ?? (
          <EmptyState role="alert" title="Unable to load" action={<Retry failure={state} label="Try again" />}>
            {problemMessage(state.problem)}
          </EmptyState>
        )}
      </UnsafeAsyncRegion>
    );
  }

  const { refresh } = state;
  const notice = refresh.kind === 'failed' && (
    <ActionCallout
      title="Refresh failed"
      description={`Showing the last result. ${problemMessage(refresh.problem)}`}
      tone="warning"
      action={<Retry failure={refresh} label="Retry refresh" />}
    />
  );

  return (
    <UnsafeAsyncRegion
      reason="Keep custom pickers and drafts mounted across refreshes inside a parent form or workspace"
      {...region}
      state="ready"
      readState={refresh.kind === 'idle' ? 'ready' : 'retained'}
      isRefreshing={refresh.kind === 'pending' || (refresh.kind === 'failed' && refresh.isRetrying)}
    >
      {children(state.value, notice)}
    </UnsafeAsyncRegion>
  );
}
