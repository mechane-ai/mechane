import type { MutateAction } from '@mechane-ai/elements/layout';
import { useManagedWrite } from '../managed-command.ts';

export function useArchiveAction(kind: 'agent' | 'session', name: string, archive: () => Promise<void>): MutateAction {
  const onRun = useManagedWrite({ run: archive, success: `Archived ${name}` });

  return {
    kind: 'mutate',
    label: `Archive ${kind}`,
    onRun,
    consequence: 'destructive',
    confirm: {
      title: `Archive ${name}?`,
      description:
        kind === 'agent'
          ? 'This agent will leave the directory. Its existing sessions retain their history.'
          : 'This session will leave the session list and stop accepting messages. Its history stays available.',
      confirmLabel: `Archive ${kind}`,
      tone: 'negative',
    },
  };
}
