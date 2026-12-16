import { wireStruct } from '@mechane/records';
import {
  ManagedWorkerAllocation,
  SandboxPhase,
  SandboxStopPhase,
  StartupFailure,
  StartupPhase,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';

const Allocation = { Active: 'active', Releasing: 'releasing', Released: 'released' } as const;

const Queue = {
  Empty: 'empty',
  Queued: 'queued',
  WorkspaceFull: 'workspace_full',
  InstallationFull: 'installation_full',
  Disabled: 'disabled',
  Recovering: 'recovering',
} as const;

const Status = {
  Empty: 'empty',
  Starting: 'starting',
  Ready: 'ready',
  Sleeping: 'sleeping',
  RecoveryRequired: 'recovery_required',
  External: 'external',
  Unavailable: 'unavailable',
} as const;

/** The operator report can contain private process details. Only bounded status fields reach the Console. */
export const ConsoleSessionComputer = wireStruct({
  fields: {
    queue: Schema.OptionFromNullOr(Schema.Enum(Queue)),
    allocation: Schema.OptionFromNullOr(Schema.Enum(Allocation)),
    generation: Schema.OptionFromNullOr(ManagedWorkerAllocation.fields.generation),
    status: Schema.Enum(Status),
    phase: Schema.OptionFromNullOr(Schema.Enum(SandboxPhase)),
    startupPhase: Schema.OptionFromNullOr(Schema.Enum(StartupPhase)),
    lastStartupFailure: Schema.OptionFromNullOr(Schema.Enum(StartupFailure)),
    stopPhase: Schema.OptionFromNullOr(Schema.Enum(SandboxStopPhase)),
    isCheckpointing: Schema.Boolean,
    hasSaveFailure: Schema.Boolean,
  },
});

export type ConsoleSessionComputer = typeof ConsoleSessionComputer.Type;
