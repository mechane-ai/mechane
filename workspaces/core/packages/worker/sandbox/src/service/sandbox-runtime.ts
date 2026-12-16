import { MachineStatus, openSandboxStore } from '@mechane/sandbox-store';
import { StartupFailure } from '@mechane/sandbox-wire';
import { afterSettling } from '@mechane/utilities';
import { DateTime, Option } from 'effect';
import { canHandoffInstalledWorker } from '../capacity/installed-handoff.ts';
import { machineCapacity } from '../capacity/machine-capacity.ts';
import type { SandboxRuntimeEnvironment } from '../environment.ts';
import { machineProvider } from '../providers/machine-provider.ts';
import { sandboxRuntimeSettings, sandboxSettings } from '../providers/sandbox-settings.ts';
import type { sandboxCalls } from '../sandbox-calls.ts';
import type { WorkspaceProviderStepInput } from '../types.ts';
import {
  destroyInstalledWorkspace,
  observeInstalledWorkspace,
  releaseInstalledWorkspace,
  startInstalledWorkspace,
  touchInstalledWorkspace,
} from '../workspace/installed-session-workspace.ts';
import { createManagedMachineController, ManagedAllocationInactive } from './managed-machine-controller.ts';

type RuntimeInput = {
  readonly state: DurableObjectState;
  readonly environment: SandboxRuntimeEnvironment;
  readonly previousDeadline: Option.Option<DateTime.Utc>;
  readonly calls: ReturnType<typeof sandboxCalls>;
  readonly armBackground: () => Promise<void>;
  readonly pendingFiles: () => Option.Option<Promise<void>>;
};

/** Only an ordinary operation may migrate storage, select a provider or resume an idle deadline. */
export function openSandboxRuntime(input: RuntimeInput) {
  const { state, environment, previousDeadline } = input;
  const store = openSandboxStore({ storage: state.storage });
  const settings = sandboxSettings({ store, environment });

  const provider = machineProvider({
    settings: settings.variables,
    state,
    environment,
    onStartupExit: ({ machineId }) => {
      const machine = store.liveMachine();

      if (Option.exists(machine, (value) => value.id === machineId && value.status === MachineStatus.Starting)) {
        const now = DateTime.nowUnsafe();

        store.failStartup({ machineId, failure: StartupFailure.GuestLost, now });
      }
    },
  });

  const admission = { isActive: false };
  const capacity = machineCapacity({ store, provider, isAdmittingInstalled: () => admission.isActive });
  const workspace = { bucket: settings.workspaceBucket, owner: state.id.toString() };
  const resources = { store, provider: capacity.provider, workspace };

  if (!capacity.isInstalled() && Option.isSome(previousDeadline)) {
    if (Option.isSome(store.liveMachine()) && Option.isNone(store.sandboxIdleAt())) {
      store.setSandboxIdleAt({ at: previousDeadline.value });
    }
  }

  function setAdmission(isActive: boolean): void {
    admission.isActive = isActive;
  }

  const managed = installedController({ ...input, resources, capacity, setAdmission });

  return { ...resources, capacity, managed, providerName: settings.variables.provider };
}

type ControllerInput = RuntimeInput & {
  readonly resources: WorkspaceProviderStepInput;
  readonly capacity: ReturnType<typeof machineCapacity>;
  readonly setAdmission: (isActive: boolean) => void;
};

function installedController(controller: ControllerInput) {
  const { state, calls, resources, capacity, pendingFiles, armBackground } = controller;
  const settings = sandboxRuntimeSettings(controller);

  function guard({ generation, claim }: Pick<Parameters<typeof canHandoffInstalledWorker>[0], 'generation' | 'claim'>) {
    return () => canHandoffInstalledWorker({ settings, owner: capacity.requireOwner(), generation, claim });
  }

  return createManagedMachineController({
    storage: state.storage,
    observed: (input) =>
      calls.run({ run: () => observeInstalledWorkspace({ ...resources, ...input, canHandoff: guard(input) }) }),
    start: (input) => calls.run({ run: () => launchInstalled(controller, { ...input, canHandoff: guard(input) }) }),
    touch: () => calls.run({ run: () => touchInstalledWorkspace(resources) }),
    release: () =>
      calls.run({
        run: async () => {
          const released = await releaseInstalledWorkspace(resources);

          if (!released) {
            await armBackground();
          }

          return released;
        },
      }),
    destroy: () =>
      calls.run({
        run: async () => {
          const pending = pendingFiles();

          if (Option.isSome(pending)) {
            await pending.value;
          }

          const owner = capacity.requireOwner();

          return await destroyInstalledWorkspace({ ...resources, owner });
        },
      }),
  });
}

type HandoffInput = Omit<Parameters<typeof startInstalledWorkspace>[0], keyof WorkspaceProviderStepInput>;

async function launchInstalled({ resources, capacity, setAdmission }: ControllerInput, input: HandoffInput) {
  if (!capacity.isInstalled()) {
    throw new ManagedAllocationInactive();
  }

  setAdmission(true);

  const promise = startInstalledWorkspace({ ...resources, ...input });

  return await afterSettling({ promise, run: () => setAdmission(false) });
}
