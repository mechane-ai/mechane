import { HttpHeader, HttpStatusCode } from '@mechane/records';
import type { RecordId } from '@mechane/records';
import {
  CheckpointFailureClass,
  classifyGuestFailure,
  GuestWorkspaceFailure,
  guestWorkspacePath,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import type { WorkspaceStep } from '@mechane/sandbox-wire';
import { Duration, Option, Result, Schema } from 'effect';
import { ANSWER_SLACK } from '../constants.ts';
import { WorkspaceTransferFailed } from '../errors.ts';
import type { GuestConnection, MachineIdInput } from '../types.ts';
import { observeWorkspaceTransfer } from './observe-workspace-transfer.ts';

type WorkspaceRequestInput = {
  readonly guest: GuestConnection;
  readonly machineId: MachineIdInput['machineId'];
  readonly generation: RecordId;
  readonly step: WorkspaceStep;
  /** Absent when the operation addresses the complete generation. */
  readonly part: Option.Option<number>;
  readonly init: RequestInit;
  readonly lease: Option.Option<number>;
};

/** Sends one bounded workspace request and preserves a guest failure as a tagged transfer error. */
export async function workspaceRequest({
  guest,
  machineId,
  generation,
  step,
  part,
  init,
  lease,
}: WorkspaceRequestInput): Promise<Response> {
  const path = guestWorkspacePath({ machineId, generation, step, part });
  const timeoutMillis = Duration.toMillis(ANSWER_SLACK);
  const providedSignal = Option.fromNullishOr(init.signal);
  const signal = Option.getOrElse(providedSignal, () => AbortSignal.timeout(timeoutMillis));
  const headers = new Headers(init.headers);

  if (Option.isSome(lease)) {
    const value = String(lease.value);

    headers.set(HttpHeader.MechaneCheckpointLease, value);
  }

  const pendingResponse = Option.none<Response>();
  const started = performance.now();

  const response = await observeWorkspaceTransfer({
    machineId,
    generation,
    step,
    part,
    phase: WorkspaceTransferPhase.Request,
    failurePhase: 'fetch',
    response: pendingResponse,
    run: () => guest.fetch({ path, init: { ...init, headers, signal } }),
  });

  switch (response.status) {
    case HttpStatusCode.Ok:
    case HttpStatusCode.NoContent:
      return response;
    default:
      return await failedWorkspaceResponse({ response, machineId, generation, step, part, started });
  }
}

type FailedWorkspaceResponseInput = Pick<WorkspaceRequestInput, 'machineId' | 'generation' | 'step' | 'part'> & {
  readonly response: Response;
  readonly started: number;
};

const GuestFailure = Schema.fromJsonString(GuestWorkspaceFailure);

async function failedWorkspaceResponse({
  response,
  machineId,
  generation,
  step,
  part,
  started,
}: FailedWorkspaceResponseInput): Promise<Response> {
  const observed = Option.some(response);

  const reason = await observeWorkspaceTransfer({
    machineId,
    generation,
    step,
    part,
    phase: WorkspaceTransferPhase.ResponseBody,
    failurePhase: 'body',
    response: observed,
    run: () => response.text(),
  });

  const fail: () => Promise<never> = async () => {
    const evidence = guestFailureEvidence({ reason });
    const cause = new WorkspaceTransferFailed({ generation, step, reason, ...evidence });
    const failure = Result.fail(cause);

    return Result.getOrThrow(failure);
  };

  return await observeWorkspaceTransfer({
    machineId,
    generation,
    step,
    part,
    phase: WorkspaceTransferPhase.ResponseBody,
    failurePhase: 'http',
    started,
    response: observed,
    run: fail,
  });
}

function guestFailureEvidence({ reason }: Pick<WorkspaceTransferFailed, 'reason'>): GuestWorkspaceFailure {
  const decoded = Schema.decodeUnknownResult(GuestFailure, { onExcessProperty: 'error' })(reason);

  if (Result.isSuccess(decoded)) {
    return decoded.success;
  }

  const legacy = classifyGuestFailure({ reason });

  return Option.getOrElse(legacy, () => ({ failureClass: CheckpointFailureClass.GuestRefusal }));
}
