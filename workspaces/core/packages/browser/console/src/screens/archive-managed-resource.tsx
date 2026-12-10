import { MutationButton } from '@mechane-ai/elements';
import type { ReactNode } from 'react';
import { useManagedWrite } from '../managed-command.ts';

export function ArchiveManagedResource({
  kind,
  name,
  archive,
}: {
  readonly kind: 'agent' | 'session';
  readonly name: string;
  readonly archive: () => Promise<void>;
}): ReactNode {
  const run = useManagedWrite({ run: archive, success: `Archived ${name}` });

  return (
    <MutationButton
      label={`Archive ${kind}`}
      variant="ghost"
      onRun={run}
      confirm={{
        title: `Archive ${name}?`,
        description:
          kind === 'agent'
            ? 'This agent will leave the directory. Its existing sessions retain their history.'
            : 'This session will leave the session list and stop accepting messages. Its history stays available.',
        tone: 'negative',
      }}
    />
  );
}
