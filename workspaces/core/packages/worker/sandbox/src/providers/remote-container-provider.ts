import type { SandboxTools } from '@mechane/sandbox-wire';
import { NativeSnapshotReport } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import type { MachineIdInput, MachineProvider } from '../types.ts';
import { httpGuest } from './http-guest.ts';
import { MachineCall } from './machine-object.ts';
import type { MachineObject } from './machine-object.ts';
import { machineStartupTimeout } from './machine-startup-timeout.ts';

type RemoteContainerInput = {
  readonly machine: DurableObjectStub<MachineObject>;
  readonly tools: SandboxTools;
  readonly onStartupExit: (input: MachineIdInput) => void;
};

const SnapshotObservation = Schema.OptionFromNullOr(NativeSnapshotReport);

/** The Sandbox owns recovery and capacity; this adapter only reaches its compute owner. */
export function remoteContainerProvider({ machine, tools, onStartupExit }: RemoteContainerInput): MachineProvider {
  const encode = Schema.encodeSync(MachineCall);

  return {
    startupTimeout: (input) => {
      const effectiveTools = Option.match(input?.runtime ?? Option.none(), {
        onNone: () => tools,
        onSome: (spec) => spec.additionalTools,
      });

      return machineStartupTimeout({ tools: effectiveTools });
    },
    start: ({ machineId, checkpoint, runtime }) => {
      const encoded = encode({ machineId, checkpoint, runtime: runtime ?? Option.none() });

      return machine.start(encoded);
    },
    stop: ({ machineId, checkpoint, runtime }) => {
      const encoded = encode({ machineId, checkpoint, runtime: runtime ?? Option.none() });

      return machine.stop(encoded);
    },
    isAbsent: ({ machineId }) => machine.isAbsent({ machineId }),
    confirmsIdentity: ({ machineId }) => machine.confirmsIdentity({ machineId }),
    snapshotReport: async ({ machineId }) => {
      const report = await machine.snapshotReport({ machineId });

      const decoded = Schema.decodeUnknownResult(SnapshotObservation)(report);

      return Result.getOrThrow(decoded);
    },
    restoredWorkspace: ({ machineId, checkpoint, runtime }) => {
      const selected = Option.some(checkpoint);
      const encoded = encode({ machineId, checkpoint: selected, runtime: runtime ?? Option.none() });

      return machine.restoredWorkspace(encoded);
    },
    connect: async ({ machineId }) => {
      const observed = await machine.connection({ machineId });

      if (observed.hasExited) {
        onStartupExit({ machineId });
      }

      if (!observed.isConnected) {
        return Option.none();
      }

      const guest = httpGuest({
        fetch: ({ path, init }) => {
          const url = new URL(path, 'http://machine.invalid');
          const request = new Request(url, init);

          return machine.fetch(request);
        },
      });

      return Option.some(guest);
    },
  };
}
