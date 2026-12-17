import { MachineStatus } from '@mechane/sandbox-store';
import type { LiveMachineRow, WorkspaceSnapshot } from '@mechane/sandbox-store';
import { workspaceRestoreSize, WorkspaceRestoreSource } from '@mechane/sandbox-wire';
import { DateTime, Option } from 'effect';
import type { MachineIdInput, ProviderStepInput } from '../types.ts';
import { failLateMachine, phaseDeadline } from './fail-late-machine.ts';

type StartingMachineInput = ProviderStepInput & MachineIdInput;

type TargetInput = Pick<StartingMachineInput, 'store' | 'machineId'>;

type AdmissionInput = TargetInput & { readonly head: Option.Option<WorkspaceSnapshot>; readonly now: DateTime.Utc };

function startingMachine({ store, machineId }: TargetInput): Option.Option<LiveMachineRow> {
  const live = store.liveMachine();

  if (Option.isNone(live) || live.value.id !== machineId || live.value.status !== MachineStatus.Starting) {
    return Option.none();
  }

  const drain = store.machineDrain({ machineId });

  if (Option.isSome(drain)) {
    return Option.none();
  }

  return live;
}

/** Stop only the original target when its stored budget expires. */
export async function expireLateStartup({ store, provider, machineId }: StartingMachineInput): Promise<void> {
  const machine = startingMachine({ store, machineId });

  if (Option.isSome(machine)) {
    await failLateMachine({ store, provider, machineId, startedAt: machine.value.startedAt });
  }
}

/** Retries and admission both require a live, undrained startup with its original deadline. */
export function currentStartupDeadline({ store, machineId }: TargetInput): Option.Option<DateTime.Utc> {
  const machine = startingMachine({ store, machineId });
  const startup = store.latestStartup();

  if (Option.isNone(machine) || Option.isNone(startup) || startup.value.machineId !== machineId) {
    return Option.none();
  }

  if (Option.isSome(startup.value.progress.failure)) {
    return Option.none();
  }

  const deadline = phaseDeadline({ startup: startup.value });

  return Option.some(deadline);
}

/** Recheck ownership and the completed generation after the last await and before committing readiness. */
export function canAdmitMachine({ store, machineId, head, now }: AdmissionInput): boolean {
  const deadline = currentStartupDeadline({ store, machineId });

  if (Option.isNone(deadline) || DateTime.isGreaterThan(now, deadline.value)) {
    return false;
  }

  const state = store.workspace();

  return Option.match(head, {
    onNone: () => Option.isNone(state.head),
    onSome: (snapshot) => {
      const sameHead = Option.exists(state.head, (currentHead) => currentHead.generation === snapshot.generation);

      const restored = Option.exists(state.restoration, (restoration) => {
        const sameMachine = restoration.machineId === machineId && restoration.generation === snapshot.generation;

        const complete =
          restoration.source === WorkspaceRestoreSource.Native ||
          restoration.part === workspaceRestoreSize({ archive: snapshot.archive }).parts;

        return sameMachine && complete;
      });

      return sameHead && restored;
    },
  });
}
