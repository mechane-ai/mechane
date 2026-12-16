import { SandboxProvider } from '@mechane/deployment';
import type { MachineId } from '@mechane/records';
import { MachineObjectId } from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { captureBefore } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import type { InspectionEnvironment } from '../service/machine-settings.ts';
import { installedProviderScope, passiveMachineStub } from '../service/machine-settings.ts';
import { hostProvider } from './host-provider.ts';
import { readSandboxSettings } from './read-sandbox-settings.ts';

type Target = {
  readonly environment: InspectionEnvironment;
  readonly name: string;
  readonly machineId: MachineId;
  readonly provider: InstalledWorkspaceObservation['provider'];
  readonly providerScope: Option.Option<string>;
};

type Physical = Pick<InstalledWorkspaceObservation, 'presence' | 'machineObjectId'>;
const UNKNOWN: Readonly<Physical> = { presence: 'unknown', machineObjectId: Option.none() };
const PROBE_TIMEOUT = Duration.seconds(3);

export async function inspectInstalledMachine(input: Target): Promise<Physical> {
  const promise = inspectProvider(input);
  const outcome = await captureBefore({ promise, span: PROBE_TIMEOUT });
  const observed = Option.flatMap(outcome, Result.getSuccess);

  return Option.getOrElse(observed, () => UNKNOWN);
}

async function inspectProvider({ environment, name, provider, providerScope, machineId }: Target): Promise<Physical> {
  const settings = readSandboxSettings({ variables: environment });

  if (settings.provider !== provider) {
    return UNKNOWN;
  }

  const isOriginalScope = Option.exists(providerScope, (scope) => installedProviderScope({ environment }) === scope);

  if (Option.isSome(providerScope) && !isOriginalScope) {
    return UNKNOWN;
  }

  if (settings.provider === SandboxProvider.Host) {
    const host = hostProvider(settings);

    if (isOriginalScope && (await host.isAbsent({ machineId }))) {
      return { ...UNKNOWN, presence: 'absent' };
    }

    return UNKNOWN;
  }

  const machine = passiveMachineStub({ environment, name });
  const id = Schema.decodeUnknownResult(MachineObjectId)(machine.id.toString());
  const machineObjectId = Result.getSuccess(id);

  if (await machine.isAbsent({ machineId })) {
    if (!isOriginalScope) {
      return { ...UNKNOWN, machineObjectId };
    }

    return { presence: 'absent', machineObjectId };
  }

  if (await machine.confirmsIdentity({ machineId })) {
    return { presence: 'present', machineObjectId };
  }

  return { ...UNKNOWN, machineObjectId };
}
