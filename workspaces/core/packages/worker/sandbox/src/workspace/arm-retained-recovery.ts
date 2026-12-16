import type { SandboxAlarm, SandboxStore } from '@mechane/sandbox-store';
import { capturePromise } from '@mechane/utilities';
import { DateTime, Option, Result } from 'effect';
import { RECOVERY_OBSERVE_INTERVAL } from '../constants.ts';
import { RecoveryAlarmStatus, writeRecoveryAlarm } from '../output/write-sandbox-diagnostic.ts';
import type { MachineIdInput, MachineProvider } from '../types.ts';

type AlarmInput = { readonly alarm: SandboxAlarm };
type RecoveryInput = AlarmInput & { readonly store: SandboxStore };
type RetainedInput = MachineIdInput & Pick<RecoveryInput, 'store'>;
type ObserveInput = RecoveryInput &
  MachineIdInput & {
    readonly provider: MachineProvider;
    readonly hasLiveMachine: boolean;
    readonly isScheduledAlarm: boolean;
  };

function isRetained({ store, machineId }: RetainedInput): boolean {
  const latest = store.latestMachine();

  return Option.exists(latest, (machine) => machine.id === machineId);
}

async function armRetry({ alarm }: AlarmInput): Promise<void> {
  const now = DateTime.nowUnsafe();
  const at = DateTime.addDuration(now, RECOVERY_OBSERVE_INTERVAL);

  await alarm.arm({ at });
}

/** An unverified allocation can retry ownership checks without contacting the provider. */
export async function armUnverifiedRecovery({ store, alarm }: RecoveryInput): Promise<void> {
  await armRetry({ alarm });

  const reported = Result.try(() => {
    const { recovery } = store.workspace();

    if (Option.isSome(recovery) && isRetained({ store, machineId: recovery.value.machineId })) {
      writeRecoveryAlarm({ machineId: recovery.value.machineId, status: RecoveryAlarmStatus.OwnershipUnverified });
    }
  });

  Result.getOrElse(reported, () => undefined);
}

export async function armRetainedRecovery({
  store,
  alarm,
  provider,
  machineId,
  hasLiveMachine,
  isScheduledAlarm,
}: ObserveInput): Promise<void> {
  if (!isRetained({ store, machineId })) {
    return;
  }

  const promise = provider.connect({ machineId });
  const connected = await capturePromise({ promise });

  if (Result.isFailure(connected) || Option.isSome(connected.success) || hasLiveMachine) {
    await armRetry({ alarm });
  }

  if (isScheduledAlarm) {
    const status = Result.match(connected, {
      onFailure: () => RecoveryAlarmStatus.RenewalUnknown,
      onSuccess: (guest) =>
        Option.match(guest, {
          onNone: () => RecoveryAlarmStatus.GuestUnavailable,
          onSome: () => RecoveryAlarmStatus.ProviderConnected,
        }),
    });

    writeRecoveryAlarm({ machineId, status });
  }
}
