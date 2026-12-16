import type { RecordId } from '@mechane/records';
import { CheckpointFailureClass } from '@mechane/sandbox-wire';
import type { WorkspaceStep } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import { ArchivePartInterrupted, WorkspaceTransferFailed } from '../errors.ts';
import { writeWorkspaceTransferFailure } from '../output/write-sandbox-diagnostic.ts';
import type { WorkspaceTransferFailurePhase } from '../output/write-sandbox-diagnostic.ts';
import type { MachineIdInput } from '../types.ts';

type WorkspaceTransferInput<Value> = {
  readonly machineId: MachineIdInput['machineId'];
  readonly generation: RecordId;
  readonly step: WorkspaceStep;
  readonly part: Option.Option<number>;
  readonly phase: NonNullable<WorkspaceTransferFailed['observation']>['phase'];
  readonly failurePhase: WorkspaceTransferFailurePhase;
  readonly response: Option.Option<Response>;
  readonly run: () => Promise<Value>;
  readonly started?: number;
};

type WorkspaceTransferObservation = NonNullable<WorkspaceTransferFailed['observation']>;

/** A response body can fail after headers arrive, so its timing must survive the original request wrapper. */
export async function observeWorkspaceTransfer<Value>({
  machineId,
  generation,
  step,
  part,
  phase,
  failurePhase,
  response,
  run,
  started = performance.now(),
}: WorkspaceTransferInput<Value>): Promise<Value> {
  const invoke: typeof run = async () => await run();
  const promise = invoke();
  const result = await capturePromise({ promise });

  const observed = Result.mapError(result, (cause) => {
    const finished = performance.now();
    const elapsedMs = Math.round(finished - started);
    const elapsed = Duration.millis(elapsedMs);

    writeWorkspaceTransferFailure({ machineId, generation, step, part, phase: failurePhase, response, elapsed });

    const observation: WorkspaceTransferObservation = (() => {
      if (Option.isNone(part)) {
        return { phase, elapsed };
      }

      return { phase, elapsed, part: part.value };
    })();

    return observedFailure({ generation, step, observation, failurePhase, cause });
  });

  return Result.getOrThrow(observed);
}

type ObservedFailureInput = Pick<WorkspaceTransferInput<unknown>, 'generation' | 'step' | 'failurePhase'> & {
  readonly observation: WorkspaceTransferObservation;
  readonly cause: unknown;
};

function observedFailure({
  generation,
  step,
  observation,
  failurePhase,
  cause,
}: ObservedFailureInput): WorkspaceTransferFailed {
  if (Schema.is(WorkspaceTransferFailed)(cause)) {
    return new WorkspaceTransferFailed({ ...cause, generation, step, observation });
  }

  const reason = String(cause);
  const fields = { generation, step, reason, observation };

  if (Schema.is(ArchivePartInterrupted)(cause)) {
    const failureClass = transportClass({ isTimeout: cause.isTimeout });

    return new WorkspaceTransferFailed({ ...fields, failureClass, bytes: cause.bytes, isPartReadInterrupted: true });
  }

  if (failurePhase === 'fetch') {
    const isTimeout = cause instanceof DOMException && cause.name === 'TimeoutError';
    const failureClass = transportClass({ isTimeout });

    return new WorkspaceTransferFailed({ ...fields, failureClass });
  }

  return new WorkspaceTransferFailed({ ...fields, failureClass: CheckpointFailureClass.GuestRefusal });
}

function transportClass({ isTimeout }: Pick<ArchivePartInterrupted, 'isTimeout'>): CheckpointFailureClass {
  if (isTimeout) {
    return CheckpointFailureClass.Timeout;
  }

  return CheckpointFailureClass.Transport;
}
