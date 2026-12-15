import { useCallback, useEffect, useState } from 'react';
import type { ResourceState } from '../resource.tsx';

type AccessRequest<Value> = (signal: AbortSignal) => Promise<Value>;

export function useWakeAccessRead<Value>(load: AccessRequest<Value> | undefined) {
  const [result, setResult] = useState<{ readonly load: AccessRequest<Value>; readonly state: ResourceState<Value> }>();
  const invalidate = useCallback(() => setResult(undefined), []);
  const isCurrent = result !== undefined && result.load === load;

  useEffect(() => {
    if (load === undefined || isCurrent) {
      return;
    }

    const controller = new AbortController();

    void load(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) {
          setResult({ load, state: { kind: 'ready', value, refresh: { kind: 'idle' } } });
        }
      },
      (problem: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ load, state: { kind: 'failed', problem, retry: invalidate, isRetrying: false } });
        }
      },
    );

    return () => controller.abort();
  }, [load, isCurrent, invalidate]);

  const state: ResourceState<Value> = isCurrent ? result.state : { kind: 'pending' };

  return { state, invalidate };
}
