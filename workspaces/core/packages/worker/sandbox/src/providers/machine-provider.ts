import { SandboxProvider } from '@mechane/deployment';
import type { MachineIdInput, MachineProvider } from '../types.ts';
import { hostProvider } from './host-provider.ts';
import type { MachineObject } from './machine-object.ts';
import { remoteContainerProvider } from './remote-container-provider.ts';
import type { SandboxVariables } from './schemas.ts';

/** The sandbox ledger selects a separate compute object or the local host launcher. */
type MachineProviderInput = {
  readonly settings: SandboxVariables;
  readonly getMachine: () => DurableObjectStub<MachineObject>;
  readonly onStartupExit: (input: MachineIdInput) => void;
};

/** Provider selection leaves workspace authority in the sandbox ledger. */
export function machineProvider({ settings, getMachine, onStartupExit }: MachineProviderInput): MachineProvider {
  switch (settings.provider) {
    case SandboxProvider.Container: {
      const machine = getMachine();

      return remoteContainerProvider({ machine, onStartupExit, tools: settings.additionalTools });
    }
    case SandboxProvider.Host:
      return hostProvider({
        launcherOrigin: settings.launcherOrigin,
        launcherKey: settings.launcherKey,
        additionalTools: settings.additionalTools,
        isBrowserSandboxDisabled: settings.isBrowserSandboxDisabled,
        trustedCertificatesPem: settings.trustedCertificatesPem,
      });
  }
}
