import { SandboxContainerNetwork } from '@mechane/deployment';
import { MachineId } from '@mechane/records';
import type { EgressGatewayProps } from '@mechane/sandbox-egress';
import {
  deriveRuntimeImage,
  extractImageDigest,
  GATEWAY_CERTIFICATE,
  GuestScope,
  GuestStart,
} from '@mechane/sandbox-wire';
import type { ManagedRuntimeSpec, SandboxTools } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import { CONTAINER_INACTIVITY } from '../constants.ts';
import { ContainerStartupStep } from '../output/write-container-startup-timing.ts';
import type { MachineIdInput, MachineProvider } from '../types.ts';
import { containerGuest } from './container-guest.ts';
import { CONTAINER_MACHINE_LABEL, requireContainerMachine } from './container-machine.ts';
import { containerWorkspaceCache } from './container-workspace-cache.ts';
import { machineStartupTimeout } from './machine-startup-timeout.ts';
import { observeContainerStartup } from './observe-container-startup.ts';
import { startContainer } from './start-container.ts';
import type { ContainerProviderInput } from './types.ts';

/** Reinstalls the per-instance inactivity lease before a running container's Durable Object accepts requests. */
export function containerProvider({
  container,
  state,
  onStartupExit,
  gateway,
  containerNetwork,
  additionalTools,
  isBrowserSandboxDisabled,
  trustedCertificatesPem,
  nativeImage,
  instance,
}: ContainerProviderInput): MachineProvider {
  const watched = new Set<string>();
  const expectedStops = new Set<MachineId>();

  function watchStartup({ machineId }: MachineIdInput): void {
    if (watched.has(machineId)) {
      return;
    }

    watched.add(machineId);

    async function observe(): Promise<void> {
      const promise = container.monitor();

      await capturePromise({ promise });
      watched.delete(machineId);

      if (container.running) {
        return;
      }

      if (!expectedStops.delete(machineId)) {
        const invalidation = cache.invalidateSelected({ machineId });

        await capturePromise({ promise: invalidation });
      }

      onStartupExit({ machineId });
    }

    const observation = observe();

    state.waitUntil(observation);
  }

  const timeout = Duration.toMillis(CONTAINER_INACTIVITY);

  const cache = containerWorkspaceCache({
    container,
    storage: state.storage,
    waitUntil: (promise) => state.waitUntil(promise),
    nativeImage,
    instance,
    configuration: { additionalTools, isBrowserSandboxDisabled, trustedCertificatesPem, containerNetwork },
  });

  const browserCertificateFile = Option.some<typeof GATEWAY_CERTIFICATE>(GATEWAY_CERTIFICATE).pipe(
    Option.filter(() => containerNetwork === SandboxContainerNetwork.Gateway),
  );

  if (container.running) {
    const restoreTimeout: () => Promise<void> = () => container.setInactivityTimeout(timeout);

    void state.blockConcurrencyWhile(restoreTimeout);
  }

  function resolveTools(runtime?: Option.Option<ManagedRuntimeSpec>): SandboxTools {
    return Option.match(runtime ?? Option.none(), {
      onNone: () => additionalTools,
      onSome: (spec) => spec.additionalTools,
    });
  }

  function resolveEgressProps(runtime?: Option.Option<ManagedRuntimeSpec>): EgressGatewayProps {
    return Option.match(runtime ?? Option.none(), {
      onNone: () => ({}),
      onSome: (spec) => ({ webAccess: spec.networking.webAccess, hosts: [...spec.networking.additionalHosts] }),
    });
  }

  return {
    startupTimeout: (input) => machineStartupTimeout({ tools: resolveTools(input?.runtime) }),
    start: async ({ machineId, checkpoint, runtime }) => {
      const identity = MachineId.make(machineId);

      expectedStops.delete(identity);

      const isRunning = await requireContainerMachine({ container, machineId: identity });

      if (isRunning) {
        watchStartup({ machineId: identity });

        await container.setInactivityTimeout(timeout);

        return;
      }

      const selectedRuntime = runtime ?? Option.none();
      const effectiveTools = resolveTools(selectedRuntime);
      const effectiveImage = deriveRuntimeImage({ installationImage: nativeImage, runtime: selectedRuntime });
      const runtimeDigest = Option.map(selectedRuntime, (spec) => spec.digest);

      const runtimeImageDigest = Option.flatMap(selectedRuntime, (spec) => spec.imageDigest);
      const fallbackImageDigest = extractImageDigest({ image: effectiveImage });
      const imageDigest = Option.orElse(runtimeImageDigest, () => fallbackImageDigest);

      const environment = Schema.encodeSync(GuestStart)({
        machineId: identity,
        scope: GuestScope.Container,
        additionalTools: effectiveTools,
        isBrowserSandboxDisabled,
        browserCertificateFile,
        trustedCertificatesPem,
        runtimeDigest,
        imageDigest,
      });

      const egressProps = resolveEgressProps(selectedRuntime);

      const startup = await observeContainerStartup({
        machineId,
        step: ContainerStartupStep.Cache,
        run: () => cache.startup({ machineId, checkpoint, runtime: selectedRuntime }),
      });

      const start = startContainer({
        container,
        gateway,
        environment,
        containerNetwork,
        machineId,
        startup,
        egressProps,
      });
      const started = await capturePromise({ promise: start });

      if (Result.isFailure(started)) {
        const selected = Option.fromNullishOr(startup.containerSnapshot);

        if (Option.isNone(selected)) {
          Result.getOrThrow(started);
        }

        const portable = await cache.rejected({ machineId, runtime: selectedRuntime });

        if (container.running) {
          Result.getOrThrow(started);
        }

        await startContainer({
          container,
          gateway,
          environment,
          containerNetwork,
          machineId,
          startup: portable,
          egressProps,
        });
      }

      watchStartup({ machineId: identity });
      await observeContainerStartup({
        machineId,
        step: ContainerStartupStep.InactivityLease,
        run: () => container.setInactivityTimeout(timeout),
      });
    },
    connect: () => containerGuest({ container }),
    isAbsent: async () => !container.running,
    confirmsIdentity: async ({ machineId }) => {
      function isRunning(): boolean {
        return container.running;
      }

      if (!isRunning()) {
        return false;
      }

      const inspected = await container.inspect();
      const observation = Option.fromNullishOr(inspected);

      return isRunning() && Option.exists(observation, ({ labels }) => labels[CONTAINER_MACHINE_LABEL] === machineId);
    },
    restoredWorkspace: cache.restoredWorkspace,
    snapshotReport: cache.report,
    stop: async ({ machineId, checkpoint, runtime = Option.none() }) => {
      const identity = MachineId.make(machineId);

      const isRunning = await requireContainerMachine({ container, machineId: identity });

      if (!isRunning) {
        return;
      }

      if (Option.isSome(checkpoint)) {
        await cache.capture({ machineId, checkpoint: checkpoint.value, runtime });
      }

      expectedStops.add(identity);
      await container.destroy();
    },
  };
}
