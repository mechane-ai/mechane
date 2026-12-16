import type { ControlStore } from '@mechane/control-store';
import { ConsoleSessionComputer } from '@mechane/protocol';
import type { InstalledCallDiagnostic } from '@mechane/protocol';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import type { InstalledWorkspaceInspection } from '@mechane/sandbox-wire';
import { DateTime, Option, Schema } from 'effect';
import { eligibleRepair } from './installed-inspection.ts';

type Allocation = Awaited<ReturnType<ControlStore['managed']['installed']['allocationLease']>>;
type Inspection = typeof InstalledWorkspaceInspection.Type;
type Saved = { readonly toolUseIds: ReadonlyArray<string>; readonly hasMore: boolean };
type Read = {
  readonly isInstalled: boolean;
  readonly readQueue: () => Promise<NonNullable<(typeof ConsoleSessionComputer.Encoded)['queue']>>;
  readonly readAllocation: () => Promise<Allocation>;
  readonly readWorkspace: () => Promise<Inspection | null>;
  readonly readOwnerCalls:
    | ((leaseId: string | null, saved: Saved | undefined) => Promise<ReadonlyArray<InstalledCallDiagnostic>>)
    | null;
};

const encode = Schema.encodeSync(ConsoleSessionComputer);
const unobserved = {
  diagnostics: Option.none(),
  allocation: Option.none(),
  queue: Option.none(),
  generation: Option.none(),
  phase: Option.none(),
  startupPhase: Option.none(),
  lastStartupFailure: Option.none(),
  stopPhase: Option.none(),
  isCheckpointing: false,
  hasSaveFailure: false,
} as const;

function savedCalls(allocation: Allocation, inspection: Inspection | null): Saved | undefined {
  if (allocation === null || inspection?.observation.generation !== allocation.generation) {
    return;
  }

  const saved = inspection.saved;
  const matching = saved.pairs.filter((pair) => pair.workId === allocation.workId);

  return { toolUseIds: matching.map((pair) => pair.toolUseId), hasMore: saved.hasMore };
}

function observedTime(value: string | null | undefined) {
  return Option.map(Option.fromNullishOr(value), (instant) => DateTime.makeUnsafe(instant));
}

async function ownerDiagnostics(
  readCalls: Read['readOwnerCalls'],
  allocation: Allocation,
  inspection: Inspection | null,
): Promise<ConsoleSessionComputer['diagnostics']> {
  if (readCalls === null) {
    return Option.none();
  }

  const calls = await readCalls(allocation?.leaseId ?? null, savedCalls(allocation, inspection));
  const observation = Option.fromNullishOr(inspection?.observation);

  return Option.some({
    provider: Option.fromNullishOr(allocation?.provider),
    calls,
    releaseStartedAt: observedTime(allocation?.releaseStartedAt),
    nextCheckAt: observedTime(allocation?.nextCheckAt),
    releasedAt: observedTime(allocation?.releasedAt),
    hasExposedEffects: Option.fromNullishOr(allocation?.hasExposedEffects),
    inspection: Option.map(observation, (report) => ({ ...report, repair: eligibleRepair(allocation, report) })),
  });
}

export async function readConsoleComputer({
  isInstalled,
  readAllocation,
  readQueue,
  readWorkspace,
  readOwnerCalls,
}: Read) {
  if (!isInstalled) {
    return encode({ ...unobserved, status: 'external' });
  }

  const allocation = await readAllocation();
  const queue = allocation === null || allocation.state === 'released' ? Option.some(await readQueue()) : Option.none();
  const inspection = allocation !== null && hasInstalledWorkspaceService(allocation) ? await readWorkspace() : null;
  const diagnostics = await ownerDiagnostics(readOwnerCalls, allocation, inspection);

  if (allocation === null) {
    return encode({ ...unobserved, diagnostics, queue, status: 'empty' });
  }

  const reserved = {
    diagnostics,
    queue,
    allocation: Option.some(allocation.state),
    generation: Option.some(allocation.generation),
  };
  const report = inspection?.observation;

  if (report?.generation !== allocation.generation) {
    return encode({ ...unobserved, ...reserved, status: 'unavailable' });
  }

  return encode({
    ...reserved,
    phase: Option.some(report.phase),
    status: report.status,
    startupPhase: report.startupPhase,
    lastStartupFailure: report.lastStartupFailure,
    stopPhase: report.stopPhase,
    isCheckpointing: report.isCheckpointing,
    hasSaveFailure: report.hasSaveFailure,
  });
}
