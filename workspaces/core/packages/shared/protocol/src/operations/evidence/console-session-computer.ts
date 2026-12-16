import { RecordName, wireStruct } from '@mechane/records';
import {
  InstalledWorkspaceObservation,
  ManagedWorkerAllocation,
  SandboxPhase,
  SandboxStopPhase,
  StartupFailure,
  StartupPhase,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import { InstalledCallDiagnostic } from './installed-call-diagnostic.ts';

const Allocation = { Active: 'active', Releasing: 'releasing', Released: 'released' } as const;

const Queue = {
  Empty: 'empty',
  Queued: 'queued',
  WorkspaceFull: 'workspace_full',
  InstallationFull: 'installation_full',
  DispatchHeld: 'dispatch_held',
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

const OwnerDiagnostics = wireStruct({
  fields: {
    provider: Schema.OptionFromNullOr(RecordName),
    releaseStartedAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromString),
    nextCheckAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromString),
    releasedAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromString),
    hasExposedEffects: Schema.OptionFromNullOr(Schema.Boolean),
    calls: Schema.Array(InstalledCallDiagnostic),
    inspection: Schema.OptionFromNullOr(InstalledWorkspaceObservation),
  },
});

export const ConsoleSessionComputer = wireStruct({
  fields: {
    diagnostics: Schema.OptionFromNullOr(OwnerDiagnostics),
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
