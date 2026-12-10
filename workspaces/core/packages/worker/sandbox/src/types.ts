import type { MachineId } from '@mechane/records';
import type { ExecutionRow, ExecutionStatus, SandboxStore, WorkspaceSnapshot } from '@mechane/sandbox-store';
import type {
  ExecutionEnvironment,
  GuestStatus,
  ManagedRuntimeSpec,
  NativeSnapshotReport,
} from '@mechane/sandbox-wire';
import type { Duration, Option } from 'effect';
import type { GuestAnswer } from './schemas.ts';

/** A row of one status. */
export type StatusOf<S> = { readonly status: S };

/** A dispatched execution, as the store holds it, with the machine it was sent to. */
export type DispatchedExecution = Extract<ExecutionRow, StatusOf<typeof ExecutionStatus.Dispatched>>;

/** A request to a machine's guest: its path and query, below the machine's origin, and the rest of the request. */
export type GuestRequestInput = { readonly path: string; readonly init: RequestInit };

export type MachineIdInput = { readonly machineId: MachineId };

export type MachineRuntimeInput = { readonly runtime?: Option.Option<ManagedRuntimeSpec> };

export type MachineStartInput = MachineIdInput &
  MachineRuntimeInput & { readonly checkpoint: Option.Option<WorkspaceSnapshot> };

export type MachineStopInput = MachineStartInput;

export type MachineCheckpointInput = MachineIdInput & MachineRuntimeInput & { readonly checkpoint: WorkspaceSnapshot };

/** One machine's guest, reached by HTTP. */
export type GuestTransport = { readonly fetch: (input: GuestRequestInput) => Promise<Response> };

export type ExecuteMachineInput = {
  readonly execution: DispatchedExecution;
  /** None observes an existing command without submitting credentials. */
  readonly environment: Option.Option<ExecutionEnvironment>;
  readonly wait: Duration.Duration;
};

/** The guest's health and idempotent execution protocol, independent of its hosting service. */
export type GuestConnection = {
  readonly fetch: GuestTransport['fetch'];
  readonly startup: (input: MachineIdInput) => Promise<Option.Option<GuestStatus>>;
  readonly health: (input: MachineIdInput) => Promise<boolean>;
  readonly execute: (input: ExecuteMachineInput) => Promise<GuestAnswer>;
};

/** Starts, reaches, and stops machines; mechane owns their workspace durability. */
export type MachineProvider = {
  /** The declared tool manifest determines the bounded cold startup deadline. */
  readonly startupTimeout: (input?: MachineRuntimeInput) => Duration.Duration;
  /** Starts or rejoins the identity without resetting its files; capacity owns replacement. */
  readonly start: (input: MachineStartInput) => Promise<void>;
  /** Reads the machine's guest without allocating; none before it runs and after it stops. */
  readonly connect: (input: MachineIdInput) => Promise<Option.Option<GuestConnection>>;
  /** Positive platform absence only; unavailable health and inspection errors cannot establish loss. */
  readonly isAbsent: (input: MachineIdInput) => Promise<boolean>;
  /** Control-plane evidence that this physical instance belongs to the requested machine. */
  readonly confirmsIdentity: (input: MachineIdInput) => Promise<boolean>;
  /** Confirms the machine stopped. A rejection does not acknowledge stop or permit capacity release. */
  readonly stop: (input: MachineStopInput) => Promise<void>;
  /** A provider cache may accelerate only the exact committed generation on this physical machine. */
  readonly restoredWorkspace: (input: MachineCheckpointInput) => Promise<boolean>;
  readonly snapshotReport: (input: MachineIdInput) => Promise<Option.Option<NativeSnapshotReport>>;
};

/** The object-owned bucket and namespace of every portable workspace generation. */
export type WorkspaceFiles = { readonly bucket: R2Bucket; readonly owner: string };

export type ProviderStepInput = { readonly store: SandboxStore; readonly provider: MachineProvider };

export type WorkspaceProviderStepInput = ProviderStepInput & { readonly workspace: WorkspaceFiles };
