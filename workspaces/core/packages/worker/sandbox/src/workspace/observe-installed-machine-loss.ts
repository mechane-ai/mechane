import { MachineStatus } from '@mechane/sandbox-store';
import { DateTime, Option } from 'effect';
import type { ProviderStepInput } from '../types.ts';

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
