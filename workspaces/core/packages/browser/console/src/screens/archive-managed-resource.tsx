import { Button } from '@mechane-ai/elements';
import { toast } from '@mechane-ai/elements/feedback';
import { ConfirmDialog } from '@mechane-ai/elements/overlays';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';

export function ArchiveManagedResource({
  kind,
  name,
  archive,
}: {
  readonly kind: 'agent' | 'session';
  readonly name: string;
  readonly archive: () => Promise<void>;
}): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const label = `Archive ${kind}`;

  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ConfirmDialog
        isOpen={isOpen}
        onOpenChange={setOpen}
        title={`Archive ${name}?`}
        description={
          kind === 'agent'
            ? 'This agent will leave the directory. Its existing sessions retain their history.'
            : 'This session will leave the session list and stop accepting messages. Its history stays available.'
        }
        confirmLabel={label}
        tone="danger"
        isPending={isPending}
        error={command.error}
        onConfirm={() =>
          command.run('archive', archive, () => {
            setOpen(false);
            toast.success({ title: `Archived ${name}` });
          })
        }
      />
    </>
  );
}
