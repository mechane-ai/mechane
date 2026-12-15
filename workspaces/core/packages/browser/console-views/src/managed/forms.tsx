import { Button } from '@mechane-ai/elements';
import { PromptInput } from '@mechane-ai/elements/ai';
import { SelectControl } from '@mechane-ai/elements/forms';
import type { ReactNode } from 'react';

type Thread = { readonly id: string; readonly name: string; readonly parentThreadId: string | null };

export function SessionThreadPicker({
  threads,
  threadId,
  onSelect,
}: {
  readonly threads: ReadonlyArray<Thread>;
  readonly threadId?: string | undefined;
  readonly onSelect: (threadId: string | undefined) => void;
}): ReactNode {
  if (threads.length === 0 && threadId === undefined) {
    return null;
  }

  const items = threads.map((thread) => ({
    value: thread.id,
    label: thread.name.length === 0 ? thread.id : thread.name,
  }));

  if (threadId !== undefined && !items.some((item) => item.value === threadId)) {
    items.push({ value: threadId, label: threadId });
  }

  return (
    <SelectControl
      label="Conversation thread"
      value={threadId ?? ''}
      items={[{ value: '', label: 'Session activity' }, ...items]}
      onValueChange={(id) => onSelect(id === '' || id === null ? undefined : id)}
    />
  );
}

export function SessionComposer({
  value,
  onChange,
  onSend,
  isPending,
  isDisabled,
  onInterrupt,
  isInterruptPending,
  error,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSend: () => void;
  readonly isPending: boolean;
  readonly isDisabled?: boolean;
  readonly onInterrupt?: (() => void) | undefined;
  readonly isInterruptPending?: boolean | undefined;
  readonly error?: string | undefined;
}): ReactNode {
  return (
    <PromptInput
      isCompact
      name="message"
      label="Message this session"
      placeholder="Message this session…"
      value={value}
      onValueChange={onChange}
      onSubmit={onSend}
      enterBehavior="submit"
      isPending={isPending}
      isSubmitDisabled={value.trim().length === 0}
      disabled={isDisabled ?? false}
      error={error}
      controls={
        onInterrupt === undefined ? undefined : (
          <Button
            variant="ghost"
            type="button"
            data-agent-confirm="Interrupt this session?"
            onClick={onInterrupt}
            isPending={isInterruptPending ?? false}
            pendingLabel="Interrupting…"
          >
            Interrupt session
          </Button>
        )
      }
    />
  );
}
