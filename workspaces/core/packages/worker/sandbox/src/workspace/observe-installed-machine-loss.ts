import { HttpStatusCode } from '@mechane/records';
import { FileCheckpointResult, MachineStatus } from '@mechane/sandbox-store';
import { SandboxStopOrigin, SandboxStopPhase } from '@mechane/sandbox-wire';
import { DateTime, Option } from 'effect';
import { advanceCheckpoint } from '../checkpoints/advance-checkpoint.ts';
import { checkpointInactiveEnvironment } from '../checkpoints/checkpoint-inactive-environment.ts';
import type { ProviderStepInput, MachineIdInput, WorkspaceProviderStepInput } from '../types.ts';
import { advanceSandboxStop } from './advance-sandbox-stop.ts';
import { requestSandboxStop } from './request-sandbox-stop.ts';

type LostCheckpointInput = WorkspaceProviderStepInput & MachineIdInput;

/** An unavailable guest retains its identity until the provider confirms physical absence. */
export async function observeInstalledMachineLoss({ store, provider }: ProviderStepInput): Promise<boolean> {
  const live = store.liveMachine();

  if (Option.exists(live, ({ status }) => status === MachineStatus.Starting)) {
    return false;
  }

  const machine = Option.orElse(live, () => store.latestMachine());

  if (Option.isNone(machine)) {
    return false;
  }

  const machineId = machine.value.id;

  if (!(await provider.isAbsent({ machineId }))) {
    return false;
  }

  return store.atomic({
    run: () => {
      const current = store.latestMachine();

      if (!Option.exists(current, ({ id }) => id === machineId)) {
        return false;
      }

      const now = DateTime.nowUnsafe();

      store.confirmInstalledLoss({ machineId, now });

      return true;
    },
  });
}

export function releasedFileStatus({ store }: Pick<WorkspaceProviderStepInput, 'store'>): number {
  const saved = checkpointInactiveEnvironment({ store });

  if (FileCheckpointResult.guards.Failed(saved) || Option.isSome(store.workspace().recovery)) {
    return HttpStatusCode.Gone;
  }

  return HttpStatusCode.NoContent;
}

export async function releaseLostMachine(input: LostCheckpointInput): Promise<number> {
  const { store, provider, machineId } = input;

  if (!(await settleLostCheckpoint(input))) {
    return HttpStatusCode.Accepted;
  }

  requestSandboxStop({ store, origin: SandboxStopOrigin.Explicit });

  const stopped = await advanceSandboxStop(input);

  if (stopped.phase === SandboxStopPhase.Failed) {
    const checkpoint = Option.none();

    await provider.stop({ machineId, checkpoint });
  } else if (stopped.phase !== SandboxStopPhase.Completed) {
    return HttpStatusCode.Unavailable;
  }

  if (!(await provider.isAbsent({ machineId }))) {
    return HttpStatusCode.Unavailable;
  }

  return releasedFileStatus({ store });
}

async function settleLostCheckpoint({ store, provider, workspace, machineId }: LostCheckpointInput): Promise<boolean> {
  const state = store.workspace();
  const checkpoint = state.checkpoint;

  if (Option.isSome(checkpoint)) {
    if (checkpoint.value.machineId !== machineId) {
      return false;
    }

    await advanceCheckpoint({ store, provider, workspace, checkpoint: checkpoint.value });

    const current = store.workspace();

    if (Option.isSome(current.checkpoint)) {
      return false;
    }
  }

  const recovery = store.workspace().recovery;

  if (Option.isSome(recovery) && recovery.value.machineId === machineId) {
    const installed = store.installedMachineRecovery({ machineId });

    if (Option.exists(installed, (value) => value.isLost)) {
      const saved = checkpointInactiveEnvironment({ store });

      if (!FileCheckpointResult.guards.Failed(saved)) {
        store.clearLiveRecovery(recovery.value);
      }
    }
  }

  return true;
}
