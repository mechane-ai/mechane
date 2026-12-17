import { MachineStatus } from '@mechane/sandbox-store';
import type { WorkspaceRestoration } from '@mechane/sandbox-store';
import { CheckpointFailureClass, WorkspaceRestoreSource, WorkspaceStep } from '@mechane/sandbox-wire';
import type { GuestStatus } from '@mechane/sandbox-wire';
import { Option, Result } from 'effect';
import { WorkspaceTransferFailed } from '../../errors.ts';
import type { MachineIdInput, WorkspaceProviderStepInput } from '../../types.ts';

type CurrentRestorationInput = Pick<WorkspaceProviderStepInput, 'store'> & {
  readonly restoration: WorkspaceRestoration;
};

type RestoreGuestInput = Pick<WorkspaceProviderStepInput, 'store'> & MachineIdInput;
type InitialRestorationInput = RestoreGuestInput & Pick<WorkspaceRestoration, 'generation' | 'startedAt'>;
type RestoreBatch = { readonly restoration: WorkspaceRestoration; readonly canReplay: boolean };

function restoreGuest({ store, machineId }: RestoreGuestInput): Option.Option<GuestStatus> {
  const live = store.liveMachine();

  if (!Option.exists(live, (machine) => machine.id === machineId && machine.status === MachineStatus.Starting)) {
    return Option.none();
  }

  const startup = store.latestStartup();
  const current = Option.filter(startup, (value) => value.machineId === machineId);

  return Option.flatMap(current, (value) => value.guest);
}

export function initialRestoration({
  store,
  machineId,
  generation,
  startedAt,
}: InitialRestorationInput): WorkspaceRestoration {
  const restoration = { machineId, generation, startedAt, part: 0, source: WorkspaceRestoreSource.Archive };
  const guest = restoreGuest({ store, machineId });

  if (Option.exists(guest, (value) => value.isRestorePartReplaySupported === undefined)) {
    return { ...restoration, isLegacyBatchReady: true };
  }

  return restoration;
}

export function beginRestoreBatch({ store, restoration }: CurrentRestorationInput): RestoreBatch {
  const { isLegacyBatchReady, ...issued } = restoration;
  const guest = restoreGuest({ store, machineId: restoration.machineId });

  if (Option.isSome(guest) && guest.value.isRestorePartReplaySupported === true && isLegacyBatchReady === undefined) {
    return { restoration, canReplay: true };
  }

  if (Option.isNone(guest) || guest.value.isRestorePartReplaySupported !== undefined || isLegacyBatchReady !== true) {
    const cause = new WorkspaceTransferFailed({
      generation: restoration.generation,
      step: WorkspaceStep.Part,
      failureClass: CheckpointFailureClass.GenerationConflict,
      reason: 'cannot safely resume an unconfirmed restore batch',
    });

    const failure = Result.fail(cause);

    return Result.getOrThrow(failure);
  }

  // A restart after any PUT must not replay a batch on a guest that writes parts in place.
  store.saveRestoration(issued);

  return { restoration: issued, canReplay: false };
}

/** A delayed transfer can advance only its original machine, generation, and saved cursor. */
export function isCurrentRestoration({ store, restoration }: CurrentRestorationInput): boolean {
  const current = store.workspace().restoration;

  return Option.exists(current, (value) => {
    const sameMachine = value.machineId === restoration.machineId && value.generation === restoration.generation;
    const sameProgress = value.source === restoration.source && value.part === restoration.part;

    return sameMachine && sameProgress && value.isLegacyBatchReady === restoration.isLegacyBatchReady;
  });
}
