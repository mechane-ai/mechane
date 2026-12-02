import { Button } from '@mechane-ai/elements';
import { AsyncRegion, EmptyState, toast } from '@mechane-ai/elements/feedback';
import { problemMessage } from '@mechane/console-data';
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

type RefreshState =
  | { readonly kind: 'idle' | 'pending' }
  | { readonly kind: 'failed'; readonly problem: unknown; readonly retry: () => void; readonly isRetrying: boolean };

export type ResourceState<T> =
  | { readonly kind: 'pending' }
  | { readonly kind: 'failed'; readonly problem: unknown; readonly retry: () => void; readonly isRetrying: boolean }
  | { readonly kind: 'ready'; readonly value: T; readonly refresh: RefreshState };

type ResourceViewProps<T> = {
  readonly state: ResourceState<T>;
  readonly placeholder: ReactNode;
  readonly children: (value: T, notice: ReactNode) => ReactNode;
  readonly label?: string;
  readonly failure?: ReactNode;
};

export function ResourceView<T>({
  state,
  placeholder,
  children,
  failure,
  label = 'Loading content',
}: ResourceViewProps<T>): ReactNode {
  const refreshToastId = useId();
  const latestRetry = useRef<(() => void) | undefined>(undefined);
  const failedRefresh = state.kind === 'ready' && state.refresh.kind === 'failed' ? state.refresh : undefined;
  const refreshProblem = failedRefresh === undefined ? undefined : problemMessage(failedRefresh.problem);

  latestRetry.current = failedRefresh?.retry;

  useEffect(() => {
    if (failedRefresh === undefined || refreshProblem === undefined) {
      toast.dismiss({ id: refreshToastId });

      return;
    }

    if (failedRefresh.isRetrying) {
      toast.loading({ id: refreshToastId, title: 'Retrying refresh', description: 'Showing the last result.' });

      return;
    }

    toast.error({
      id: refreshToastId,
      title: 'Refresh failed',
      description: `Showing the last result. ${refreshProblem}`,
      shouldPersist: true,
      action: { label: 'Retry refresh', shouldDismiss: false, onClick: () => latestRetry.current?.() },
    });
  }, [failedRefresh, refreshProblem, refreshToastId]);

  useEffect(
    () => () => {
      toast.dismiss({ id: refreshToastId });
    },
    [refreshToastId],
  );

  switch (state.kind) {
    case 'ready':
      return (
        <AsyncRegion state="ready" label={label} placeholder={placeholder}>
          {children(state.value, null)}
        </AsyncRegion>
      );
    case 'failed':
      return (
        <AsyncRegion state="failed" label={label} placeholder={placeholder}>
          {failure ?? (
            <div role="alert">
              <EmptyState
                title="Unable to load"
                action={
                  <Button onClick={state.retry} isPending={state.isRetrying} pendingLabel="Trying again…">
                    Try again
                  </Button>
                }
              >
                {problemMessage(state.problem)}
              </EmptyState>
            </div>
          )}
        </AsyncRegion>
      );
    case 'pending':
      return <AsyncRegion state="pending" label={label} placeholder={placeholder} />;
  }
}
