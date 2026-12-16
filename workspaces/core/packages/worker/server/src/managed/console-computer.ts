import { ConsoleSessionComputer } from '@mechane/protocol';
import { SandboxReport } from '@mechane/sandbox-wire';
import { Option, Schema } from 'effect';

type Reservation = {
  readonly state: NonNullable<(typeof ConsoleSessionComputer.Encoded)['allocation']>;
  readonly generation: number;
};
type Read = {
  readonly isInstalled: boolean;
  readonly readQueue: () => Promise<NonNullable<(typeof ConsoleSessionComputer.Encoded)['queue']>>;
  readonly readAllocation: () => Promise<Reservation | null>;
  readonly readWorkspace: () => Promise<Response | null>;
};

const encode = Schema.encodeSync(ConsoleSessionComputer);
const unobserved = {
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

export async function readConsoleComputer({ isInstalled, readAllocation, readQueue, readWorkspace }: Read) {
  if (!isInstalled) {
    return encode({ ...unobserved, status: 'external' });
  }

  const allocation = await readAllocation();
  const queue = allocation === null || allocation.state === 'released' ? Option.some(await readQueue()) : Option.none();

  // Work may still be queued. Avoid creating a sandbox owner just to inspect it.
  if (allocation === null) {
    return encode({ ...unobserved, queue, status: 'empty' });
  }

  const reserved = { queue, allocation: Option.some(allocation.state), generation: Option.some(allocation.generation) };

  const response = await readWorkspace();

  if (response === null) {
    return encode({ ...unobserved, ...reserved, status: 'unavailable' });
  }

  const payload: unknown = await response.json();
  const report = Schema.decodeUnknownSync(SandboxReport)(payload);
  const { environment: workspace, phase, status } = report;
  const lastError = workspace.durability?.lastError ?? Option.none();

  return encode({
    ...reserved,
    phase: Option.some(phase),
    status: Schema.decodeUnknownSync(ConsoleSessionComputer.to.fields.status)(status),
    startupPhase: Option.map(workspace.startup, (startup) => startup.progress.phase),
    lastStartupFailure: Option.map(workspace.lastStartupFailure, (failure) => failure.code),
    stopPhase: Option.map(workspace.stop, (stop) => stop.phase),
    isCheckpointing: Option.isSome(workspace.checkpoint),
    hasSaveFailure: Option.isSome(lastError),
  });
}
