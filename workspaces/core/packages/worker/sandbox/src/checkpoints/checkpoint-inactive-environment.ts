import { FileCheckpointPurpose, FileCheckpointResult } from '@mechane/sandbox-store';
import type { SandboxStore } from '@mechane/sandbox-store';
import { Option } from 'effect';

type InactiveEnvironmentInput = {
  readonly store: Pick<
    SandboxStore,
    | 'workspace'
    | 'latestReadyMachine'
    | 'machineDrain'
    | 'fileCheckpointResult'
    | 'portableMaintenance'
    | 'installedMachineRecovery'
  >;
};

/** Only a matching frozen drain proves a stopped machine's final files; ordinary snapshots resume their writers. */
export function checkpointInactiveEnvironment({ store }: InactiveEnvironmentInput): FileCheckpointResult {
  const head = store.workspace().head;
  const previousMachine = store.latestReadyMachine();

  if (Option.isNone(previousMachine)) {
    return Option.match(head, {
      onNone: () => FileCheckpointResult.cases.Unallocated.make({}),
      onSome: ({ generation }) => FileCheckpointResult.cases.Committed.make({ generation }),
    });
  }

  const installed = store.installedMachineRecovery({ machineId: previousMachine.value.id });

  if (Option.isSome(installed) && installed.value.isLost) {
    const expected = installed.value.generation;

    if (Option.isNone(expected) && Option.isNone(head)) {
      return FileCheckpointResult.cases.Unallocated.make({});
    }

    if (Option.isSome(expected) && Option.exists(head, ({ generation }) => generation === expected.value)) {
      return FileCheckpointResult.cases.Committed.make({ generation: expected.value });
    }

    return FileCheckpointResult.cases.Failed.make({
      reason: 'The last committed generation for the lost installed machine is unavailable',
    });
  }

  const maintenance = store.portableMaintenance();

  const lastDeletedMachineId = Option.flatMap(maintenance, (operation) =>
    Option.fromUndefinedOr(operation.lastDeletedMachineId),
  );

  if (Option.isNone(head) && Option.contains(lastDeletedMachineId, previousMachine.value.id)) {
    return FileCheckpointResult.cases.Unallocated.make({});
  }

  const drain = store.machineDrain({ machineId: previousMachine.value.id });

  if (Option.isSome(head) && Option.isSome(drain)) {
    const purpose = FileCheckpointPurpose.cases.Drain.make(drain.value);
    const finalCheckpoint = store.fileCheckpointResult({ purpose });

    if (
      Option.isSome(finalCheckpoint) &&
      FileCheckpointResult.guards.Committed(finalCheckpoint.value) &&
      finalCheckpoint.value.generation === head.value.generation
    ) {
      return finalCheckpoint.value;
    }
  }

  return FileCheckpointResult.cases.Failed.make({
    reason:
      'The environment lost its machine without a matching final file checkpoint; its latest writes could not be saved',
  });
}
