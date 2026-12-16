import { SandboxProvider } from '@mechane/deployment';
import { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { createHash } from 'node:crypto';
import type { SandboxEnvironment, SandboxRuntimeEnvironment } from '../environment.ts';
import type { MachineObject } from '../providers/machine-object.ts';
import { readSandboxSettings } from '../providers/read-sandbox-settings.ts';
import { namespaceId, passiveStub } from './settings.ts';
import type { ReadNamespace } from './settings.ts';

type MachineStubInput = { readonly environment: SandboxEnvironment; readonly name: string };

/** A sandbox's stable ledger identity names its replaceable compute owner. */
export function machineStub({ environment, name }: MachineStubInput): DurableObjectStub<MachineObject> {
  const namespace = environment.MACHINES;

  return namespace.getByName(name);
}

export function passiveMachineStub({ environment, name }: ProviderInput & { readonly name: string }) {
  return passiveStub(environment.MACHINES, name);
}

type ConfiguredProvider = Pick<
  InstalledWorkspaceObservation,
  'configuredApplicationName' | 'configuredMachineNamespaceId' | 'configuredSandboxNamespaceId'
>;

type MachineInspection = Pick<MachineObject, 'isAbsent' | 'confirmsIdentity'> & { readonly id: DurableObjectId };

export type InspectionEnvironment = Pick<
  SandboxRuntimeEnvironment,
  'SANDBOXES' | 'MECHANE_CONTAINER_APPLICATION_NAME'
> & { readonly MACHINES: ReadNamespace<MachineInspection> };

type ProviderInput = { readonly environment: InspectionEnvironment };
const fields = InstalledWorkspaceObservation.fields;

/** Namespace fingerprints describe this deployment. They cannot identify a legacy allocation's original owner. */
export function configuredProvider({ environment }: ProviderInput): ConfiguredProvider {
  const application = Schema.decodeUnknownResult(fields.configuredApplicationName)(
    environment.MECHANE_CONTAINER_APPLICATION_NAME,
  );

  return {
    configuredApplicationName: Option.flatten(Result.getSuccess(application)),
    configuredMachineNamespaceId: namespaceId(environment.MACHINES),
    configuredSandboxNamespaceId: namespaceId(environment.SANDBOXES),
  };
}

export function installedProviderScope({ environment }: ProviderInput): string | null {
  const { configuredApplicationName, configuredMachineNamespaceId, configuredSandboxNamespaceId } = configuredProvider({
    environment,
  });

  if (Option.isNone(configuredSandboxNamespaceId)) {
    return null;
  }

  const settings = readSandboxSettings({ variables: environment });
  const sandboxId = configuredSandboxNamespaceId.value;

  if (settings.provider === SandboxProvider.Host) {
    const scope = JSON.stringify([settings.provider, sandboxId, settings.launcherOrigin.origin]);

    return createHash('sha256').update(scope).digest('hex');
  }

  if (Option.isNone(configuredApplicationName) || Option.isNone(configuredMachineNamespaceId)) {
    return null;
  }

  const scope = JSON.stringify([
    settings.provider,
    configuredMachineNamespaceId.value,
    sandboxId,
    configuredApplicationName.value,
  ]);

  return createHash('sha256').update(scope).digest('hex');
}
