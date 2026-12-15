import { Button, Stack } from '@mechane-ai/elements';
import { DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { ConsoleData } from '@mechane/console-data';
import { SessionComputerDetails, sessionComputerRowCount } from '@mechane/console-views';
import type { ReactNode } from 'react';
import { useSessionComputer } from '../reads.ts';
import { ResourceView } from '../resource.tsx';

type Props = {
  readonly data: ConsoleData;
  readonly agentId: string;
  readonly sessionId: string;
  readonly onOpenChange: (open: boolean) => void;
};

export function SessionComputerDialog({ data, agentId, sessionId, onOpenChange }: Props): ReactNode {
  const state = useSessionComputer(data, agentId, sessionId);

  return (
    <Dialog.Root open onOpenChange={onOpenChange}>
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>Session computer</Dialog.Title>
        <Dialog.Description>
          Opening this dialog checks the latest recorded status without waking the computer.
        </Dialog.Description>
        <Stack>
          <ResourceView
            state={state}
            label="Loading computer status"
            placeholder={<DetailsPlaceholder rows={sessionComputerRowCount} label="Loading computer status" />}
          >
            {(computer, notice) => (
              <>
                {notice}
                <SessionComputerDetails computer={computer} />
              </>
            )}
          </ResourceView>
          <Dialog.Close render={<Button />}>Close</Dialog.Close>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}
