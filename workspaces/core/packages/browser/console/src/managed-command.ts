import { toast } from '@mechane-ai/elements/feedback';
import { problemMessage } from '@mechane/console-data';
import { useRef, useState } from 'react';
import { useScreenLifetime } from './use-screen-lifetime.ts';

type ManagedCommandOptions = { readonly onError?: ((message: string) => void) | undefined };

export function useManagedCommand(options?: ManagedCommandOptions) {
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const sending = useRef(false);
  const latestOnError = useRef(options?.onError);
  const isCurrent = useScreenLifetime();

  latestOnError.current = options?.onError;

  function run<Value>(name: string, execute: () => Promise<Value>, done?: (value: Value) => void): void {
    if (sending.current) {
      return;
    }

    sending.current = true;

    setPending(name);
    setError(undefined);

    async function executeCommand(): Promise<void> {
      const [result] = await Promise.allSettled([execute()]);
      sending.current = false;

      if (!isCurrent()) {
        return;
      }

      setPending(undefined);

      if (result.status === 'fulfilled') {
        done?.(result.value);
      } else {
        const message = problemMessage(result.reason);

        setError(message);
        latestOnError.current?.(message);
      }
    }

    void executeCommand();
  }

  return { pending, error, run };
}

type ManagedWrite = { readonly run: () => Promise<unknown>; readonly success: string };

export function useManagedWrite({ run, success }: ManagedWrite): () => Promise<void> {
  const isCurrent = useScreenLifetime();

  return async () => {
    try {
      await run();
    } catch (error) {
      throw new Error(problemMessage(error), { cause: error });
    }

    if (isCurrent()) {
      toast.success({ title: success });
    }
  };
}

export async function submitManaged(operation: () => Promise<unknown>) {
  try {
    await operation();
    return { status: 'ok' } as const;
  } catch (error) {
    return { status: 'error', message: problemMessage(error) } as const;
  }
}
