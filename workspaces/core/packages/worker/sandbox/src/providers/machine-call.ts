import { MachineId } from '@mechane/records';
import { WorkspaceSnapshot } from '@mechane/sandbox-store';
import { ManagedRuntimeSpec } from '@mechane/sandbox-wire';
import { Schema } from 'effect';

export const MachineCall = Schema.Struct({
  machineId: MachineId,
  checkpoint: Schema.OptionFromNullOr(WorkspaceSnapshot),
  runtime: Schema.OptionFromOptionalKey(ManagedRuntimeSpec),
});

export type MachineCallInput = typeof MachineCall.Encoded;

/** Strips an undefined runtime key so Schema.OptionFromOptionalKey decodes absent and undefined identically. */
export function normalizeMachineCall({ machineId, checkpoint, runtime }: MachineCallInput): MachineCallInput {
  if (runtime === undefined) {
    return { machineId, checkpoint };
  }

  return { machineId, checkpoint, runtime };
}
