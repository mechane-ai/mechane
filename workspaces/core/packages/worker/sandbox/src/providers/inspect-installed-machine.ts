import { SandboxProvider } from '@mechane/deployment';
import type { MachineId } from '@mechane/records';
import { MachineObjectId } from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { captureBefore } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import { hostProvider } from './host-provider.ts';
import type { MachineObject } from './machine-object.ts';
import type { SandboxVariables } from './schemas.ts';

export type MachineInspection = Pick<MachineObject, 'isAbsent' | 'confirmsIdentity'> & { readonly id: DurableObjectId };

export type MachineProbe = {
  readonly readSettings: () => SandboxVariables;
  readonly matchesScope: (scope: string) => boolean;
  readonly getMachine: () => MachineInspection;
};

type Target = {
  readonly probe: MachineProbe;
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

async function inspectProvider({ probe, provider, providerScope, machineId }: Target): Promise<Physical> {
  const settings = probe.readSettings();

  if (settings.provider !== provider) {
    return UNKNOWN;
  }

  const isOriginalScope = Option.exists(providerScope, probe.matchesScope);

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

  const machine = probe.getMachine();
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
