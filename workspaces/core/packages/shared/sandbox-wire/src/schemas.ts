import {
  boundedText,
  Bytes,
  isBetweenDuration,
  MachineId,
  RecordText,
  renamedWireStruct,
  wireStruct,
} from '@mechane/records';
import { Duration, Schema, SchemaTransformation } from 'effect';
import { BrowserCertificateVariable, BrowserSandboxDisabledVariable } from './browser-environment.ts';
import { TrustedCertificatesVariable } from './certificate-environment.ts';
import {
  EXECUTION_MAX_BYTES,
  EXECUTION_TIMEOUT_MAX,
  EXECUTION_WAIT_MAX,
  GUEST_VARIABLES,
  GuestScope,
  HostMachineStatus,
  ReceiptStatus,
} from './constants.ts';
import {
  ExecutionEnvironment,
  ExecutionEnvironmentRequired,
  OptionalExecutionEnvironment,
} from './execution-environment.ts';
import { ImageDigestVariable, RuntimeDigestVariable } from './managed-runtime.ts';
import { SandboxToolsVariable } from './tools/schemas.ts';

/** Stable command identity survives workflow retries and never becomes a filesystem path. */
export const ExecutionId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)).pipe(
  Schema.brand('ExecutionId'),
);

export type ExecutionId = typeof ExecutionId.Type;

/** A span the guest's wire writes as whole milliseconds. */
const WholeMillis = Schema.Int.pipe(Schema.decodeTo(Schema.Duration, SchemaTransformation.durationFromMillis));

export const ExecutionTimeout = WholeMillis.check(
  isBetweenDuration({ minimum: Duration.millis(1), maximum: EXECUTION_TIMEOUT_MAX }),
);

export const ExecutionWaitSpan = WholeMillis.check(
  isBetweenDuration({ minimum: Duration.zero, maximum: EXECUTION_WAIT_MAX }),
);

/** How long a request waits for its execution to settle, as a query writes it. */
export const ExecutionWait = renamedWireStruct({
  fields: { wait: Schema.NumberFromString.pipe(Schema.decodeTo(ExecutionWaitSpan)) },
  renames: { wait: 'wait_ms' },
});

export type ExecutionWait = typeof ExecutionWait.Type;

/**
 * Bash text that a process can start with. A process's argument ends at a NUL character, and the kernel refuses one
 * longer than its limit, so the guest would fail to start bash for either.
 */
export const ExecutionCommand = boundedText({ maxBytes: Bytes.make(EXECUTION_MAX_BYTES) });

/** RPC input for starting or joining a single execution in a sandbox object. */
export const RunExecutionRpcInput = Schema.Struct({
  executionId: ExecutionId,
  command: ExecutionCommand,
  timeoutMs: Schema.DurationFromMillis,
  waitMs: Schema.DurationFromMillis,
  environment: OptionalExecutionEnvironment,
});

export type RunExecutionRpcInput = typeof RunExecutionRpcInput.Type;

/** Bash text to run once from the machine's home; it and every process it starts end at its timeout. */
export const ExecutionRequest = renamedWireStruct({
  fields: {
    command: ExecutionCommand,
    /** None runs without an owner-supplied environment. */
    environment: Schema.OptionFromOptionalKey(ExecutionEnvironment),
    timeout: ExecutionTimeout,
  },
  renames: { timeout: 'timeout_ms' },
});

export type ExecutionRequest = typeof ExecutionRequest.Type;

/** The tail of an execution's combined output, and how many bytes before it the receipt left out. */
export const ExecutionOutput = wireStruct({ fields: { text: RecordText, omittedBytes: Bytes } });
export type ExecutionOutput = typeof ExecutionOutput.Type;

const Exited = renamedWireStruct({
  fields: {
    state: Schema.Literal(ReceiptStatus.Exited),
    exitCode: Schema.Int,
    duration: WholeMillis,
    output: ExecutionOutput,
  },
  renames: { duration: 'duration_ms' },
});

const TimedOut = renamedWireStruct({
  fields: { state: Schema.Literal(ReceiptStatus.TimedOut), duration: WholeMillis, output: ExecutionOutput },
  renames: { duration: 'duration_ms' },
});

/** A settled execution's receipt, which never changes but to drop its output's text from an old one. */
export const SettledReceipt = Schema.Union([Exited, TimedOut]);

export type SettledReceipt = typeof SettledReceipt.Type;

/** The command's observed outcome is separate from whether its home could be committed. */
export const SandboxCommandOutcome = Schema.Union([
  Schema.Struct({ state: Schema.Literal(ReceiptStatus.Exited), exitCode: Schema.Int }),
  Schema.Struct({ state: Schema.Literal(ReceiptStatus.TimedOut) }),
]);

export type SandboxCommandOutcome = typeof SandboxCommandOutcome.Type;

/** What the guest answers for an execution: that it still runs, or how it settled. */
export const ExecutionReceipt = Schema.Union([
  Schema.Struct({ state: Schema.Literal(ReceiptStatus.Running) }),
  Exited,
  TimedOut,
]);

export type ExecutionReceipt = typeof ExecutionReceipt.Type;

/** An absent observation proves this guest has never started the named execution. */
export const ExecutionObservation = Schema.OptionFromNullOr(ExecutionReceipt);

export type ExecutionObservation = typeof ExecutionObservation.Type;

/** A receipt's output as the RPC carries it: the guest wire's decoded form, since an RPC answer is plain data. */
const SettledOutput = Schema.toType(ExecutionOutput);

/**
 * Where an execution is, as the sandbox's object answers it: still running, settled with its receipt, uncertain or
 * unavailable. An uncertain execution's machine ended without a receipt, so it may have partly run and is never sent
 * again. An unavailable one never ran, since no machine started for it.
 */
export const ExecutionProgress = Schema.TaggedUnion({
  Running: {},
  Exited: { exitCode: Schema.Int, duration: Schema.DurationFromMillis, output: SettledOutput },
  TimedOut: { duration: Schema.DurationFromMillis, output: SettledOutput },
  Uncertain: {},
  Unavailable: {},
  PersistenceFailed: {
    reason: Schema.String,
    duration: Schema.DurationFromMillis,
    output: SettledOutput,
    /** Older saved failures did not retain the command outcome. */
    commandOutcome: Schema.OptionFromOptionalKey(SandboxCommandOutcome),
  },
});

export type ExecutionProgress = typeof ExecutionProgress.Type;

/** Observing an execution can request credentials only when that command has not started. */
export const ExecutionAttempt = Schema.Union([ExecutionProgress, ExecutionEnvironmentRequired]);
export type ExecutionAttempt = typeof ExecutionAttempt.Type;

/** The one line a guest writes to standard output once it listens, so its starter learns a port the system chose. */
export const GuestListening = Schema.Struct({ port: Schema.Int });

export type GuestListening = typeof GuestListening.Type;

/**
 * The variables a provider starts a guest with: the machine it serves, whose id every request to it must name. The id's
 * random bits are known only to the sandbox's object and the machine, so no other caller can name it.
 */
export const GuestStart = renamedWireStruct({
  fields: {
    machineId: MachineId,
    scope: Schema.Enum(GuestScope),
    additionalTools: SandboxToolsVariable,
    isBrowserSandboxDisabled: BrowserSandboxDisabledVariable,
    browserCertificateFile: BrowserCertificateVariable,
    trustedCertificatesPem: TrustedCertificatesVariable,
    runtimeDigest: RuntimeDigestVariable,
    imageDigest: ImageDigestVariable,
  },
  renames: {
    machineId: GUEST_VARIABLES.machineId,
    scope: GUEST_VARIABLES.scope,
    additionalTools: GUEST_VARIABLES.additionalTools,
    isBrowserSandboxDisabled: GUEST_VARIABLES.isBrowserSandboxDisabled,
    browserCertificateFile: GUEST_VARIABLES.browserCertificateFile,
    trustedCertificatesPem: GUEST_VARIABLES.trustedCertificatesPem,
    runtimeDigest: GUEST_VARIABLES.runtimeDigest,
    imageDigest: GUEST_VARIABLES.imageDigest,
  },
});

export type GuestStart = typeof GuestStart.Type;

/** What the Worker asks the host launcher to start a machine with: the variables a container is started with. */
export const HostMachineStart = Schema.Struct({ environment: GuestStart });

export type HostMachineStart = typeof HostMachineStart.Type;

/** What the host launcher reports for a machine, which it starts once and never again. */
export const HostMachine = Schema.Union([
  Schema.Struct({ state: Schema.Literal(HostMachineStatus.Starting) }),
  Schema.Struct({ state: Schema.Literal(HostMachineStatus.Running), port: Schema.Int }),
  Schema.Struct({ state: Schema.Literal(HostMachineStatus.Exited) }),
]);

export type HostMachine = typeof HostMachine.Type;
