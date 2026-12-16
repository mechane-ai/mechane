import { SandboxProvider } from '@mechane/deployment';
import { HttpStatusCode } from '@mechane/records';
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
import { installedProviderScope, machineStub } from './machine-settings.ts';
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
    getMachine: () => machineStub({ environment, name: state.id.toString() }),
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

  const managed = installedController({
    ...input,
    resources,
    capacity,
    setAdmission,
    providerName: settings.variables.provider,
  });

  return { ...resources, capacity, managed, providerName: settings.variables.provider };
}

type ControllerInput = RuntimeInput & {
  readonly resources: WorkspaceProviderStepInput;
  readonly providerName: SandboxProvider;
  readonly capacity: ReturnType<typeof machineCapacity>;
  readonly setAdmission: (isActive: boolean) => void;
};

function installedController(controller: ControllerInput) {
  const { state, calls, resources, capacity, armBackground } = controller;
  const settings = sandboxRuntimeSettings(controller);

  function guard({ generation, claim }: Pick<Parameters<typeof canHandoffInstalledWorker>[0], 'generation' | 'claim'>) {
    return () => canHandoffInstalledWorker({ settings, owner: capacity.requireOwner(), generation, claim });
  }

  return createManagedMachineController({
    storage: state.storage,
    providerScope: installedProviderScope({ environment: controller.environment }),
    confirmsVacancy: () => calls.run({ run: () => confirmsVacancy(controller) }),
    ownsLegacyGuest: () => ownsLegacyGuest(controller),
    observed: (input) =>
      calls.run({ run: () => observeInstalledWorkspace({ ...resources, ...input, canHandoff: guard(input) }) }),
    start: (input) => calls.run({ run: () => launchInstalled(controller, { ...input, canHandoff: guard(input) }) }),
    touch: () => calls.run({ run: () => touchInstalledWorkspace(resources) }),
    release: () =>
      calls.run({
        run: async () => {
          const released = await releaseInstalledWorkspace(resources);

          if (released !== HttpStatusCode.NoContent && released !== HttpStatusCode.Gone) {
            await armBackground();
          }

          return released;
        },
      }),
    destroy: ({ generation }) => calls.run({ run: () => destroyGeneration(controller, generation) }),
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

async function ownsLegacyGuest({ capacity, resources }: ControllerInput): Promise<boolean> {
  const held = capacity.reservation();
  const latest = resources.store.latestMachine();

  if (Option.isNone(held) || !Option.exists(latest, ({ id }) => id === held.value.machineId)) {
    return false;
  }

  return await resources.provider.confirmsIdentity({ machineId: held.value.machineId });
}

async function confirmsVacancy({ environment, state, resources, capacity, providerName }: ControllerInput) {
  if (providerName !== SandboxProvider.Container || Option.isSome(capacity.reservation())) {
    return false;
  }

  const { store } = resources;
  const workspace = store.workspace();

  if (Option.isSome(store.liveMachine()) || Option.isSome(workspace.checkpoint) || Option.isSome(workspace.recovery)) {
    return false;
  }

  const machine = machineStub({ environment, name: state.id.toString() });

  return await machine.isUnoccupied();
}

async function destroyGeneration(controller: ControllerInput, generation: number): Promise<boolean> {
  const { capacity, resources, pendingFiles } = controller;
  const pending = pendingFiles();

  if (Option.isSome(pending)) {
    await pending.value;
  }

  if (generation > 0 && Option.isNone(resources.store.latestMachine()) && !(await confirmsVacancy(controller))) {
    return false;
  }

  const owner = capacity.requireOwner();

  return await destroyInstalledWorkspace({ ...resources, owner });
}
