import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import type { RecordId } from '@mechane/records';
import { ArchiveMode, CheckpointFailureClass, WorkspaceStep } from '@mechane/sandbox-wire';
import { Deferred, Effect, Fiber, FiberSet, Option, Schema } from 'effect';
import type { Scope } from 'effect';
import { makeArchiveBaselineCache } from '../archives/capture-incremental-archive.ts';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import type { ExecutionUnstarted } from '../errors.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { FreezeLease } from '../quiescence/freeze.types.ts';
import type { ExecutionLedger, GuestSettings, ServedAnswer, WorkspaceJournal, WorkspaceRequest } from '../types.ts';
import { answerWorkspaceFile } from './answer-workspace-file.ts';
import { completeWorkspaceJob } from './complete-workspace-job.ts';

type WorkspaceJournalInput = {
  readonly onRestorePhase: ObserveStartupPhase;
  readonly folder: string;
  readonly settings: GuestSettings;
  readonly ledger: ExecutionLedger;
  readonly fibers: FiberSet.FiberSet<void, ExecutionUnstarted>;
  readonly ownedProcessGroups: () => ReadonlyArray<number>;
  readonly isBusy: (input: Pick<WorkspaceRequest, 'step' | 'archiveMode'>) => boolean;
};

type WorkspaceJob = {
  readonly step: WorkspaceStep;
  readonly archiveMode: ArchiveMode;
  readonly result: Deferred.Deferred<ServedAnswer, WorkspaceFailed>;
};

const PENDING: Readonly<ServedAnswer> = { status: HttpStatusCode.NoContent, headers: {}, body: '' };

type ConflictInput = Pick<WorkspaceFailed, 'generation' | 'step' | 'reason'>;

function generationConflict({ generation, step, reason }: ConflictInput): WorkspaceFailed {
  const evidence = { failureClass: CheckpointFailureClass.GenerationConflict } as const;

  return new WorkspaceFailed({ generation, step, reason, evidence });
}

/** Archive jobs outlive HTTP polls. Only drains retain the freeze after capture. */
export function workspaceJournal({
  folder,
  settings,
  ledger,
  fibers,
  ownedProcessGroups,
  isBusy,
  onRestorePhase,
}: WorkspaceJournalInput): WorkspaceJournal {
  const baselineCache = makeArchiveBaselineCache();
  const reserve = workspaceTransferFence();

  const state = {
    generation: Option.none<RecordId>(),
    job: Option.none<WorkspaceJob>(),
    freeze: Option.none<FreezeLease>(),
    fiber: Option.none<Fiber.Fiber<void>>(),
    isRestoreClosed: false,
    releasedThrough: 0,
    lease: 0,
  };

  const answer = Effect.fn('answer')(function* (
    input: WorkspaceRequest,
  ): Effect.fn.Return<ServedAnswer, WorkspaceFailed, Scope.Scope> {
    const { generation, step, archiveMode } = input;

    const lease = yield* checkpointLease(input);
    const admitted = yield* reserve(input);

    if (Option.exists(lease, (value) => value <= state.releasedThrough)) {
      if (step === WorkspaceStep.Release) {
        return { status: HttpStatusCode.Ok, headers: {}, body: '' };
      }

      return yield* generationConflict({ generation, step, reason: 'workspace generation was released' });
    }

    if (Option.isSome(state.generation) && state.generation.value !== generation) {
      return yield* generationConflict({
        generation,
        step,
        reason: 'another workspace generation owns the guest fence',
      });
    }

    if (!admitted) {
      return PENDING;
    }

    const isPending: (job: WorkspaceJob) => boolean = (job) => !Deferred.isDoneUnsafe(job.result);
    const isRunning = Option.exists(state.job, isPending);

    if (step === WorkspaceStep.Release) {
      if (isRunning) {
        const capture = Option.exists(
          state.job,
          (job) => job.archiveMode !== ArchiveMode.Drain && job.step === WorkspaceStep.Checkpoint,
        );

        if (!capture || Option.isNone(state.fiber)) {
          return PENDING;
        }

        yield* Fiber.interrupt(state.fiber.value);
      }

      if (Option.isSome(state.freeze)) {
        yield* state.freeze.value.resume;

        state.freeze = Option.none();
      }

      // Restore is a startup operation with no checkpoint lease to fence a delayed replay.
      state.isRestoreClosed = true;

      const released = yield* answerWorkspaceFile({ ...input, folder }).pipe(Effect.uninterruptible);

      if (Option.isSome(state.generation)) {
        ledger.resume();
      }

      state.generation = Option.none();
      state.job = Option.none();
      state.fiber = Option.none();
      const releasedLease = Option.getOrElse(lease, () => state.lease);

      state.releasedThrough = Math.max(state.releasedThrough, releasedLease);

      return released;
    }

    if (step === WorkspaceStep.Part && input.request.method === HttpMethod.Get) {
      if (isRunning) {
        return PENDING;
      }

      return yield* answerWorkspaceFile({ ...input, folder });
    }

    if (state.isRestoreClosed && step !== WorkspaceStep.Checkpoint) {
      return yield* generationConflict({ generation, step, reason: 'workspace restore was released' });
    }

    const known = state.job;

    if (Option.isSome(known)) {
      return yield* answerKnownJob({ job: known.value, generation, step, archiveMode, ledger });
    }

    if (step === WorkspaceStep.Checkpoint && Option.isSome(state.generation)) {
      return yield* generationConflict({ generation, step, reason: 'workspace generation already names a restore' });
    }

    if (isBusy({ step, archiveMode }) || !ledger.quiesce()) {
      return PENDING;
    }

    state.generation = Option.some(generation);
    state.lease = Option.getOrElse(lease, () => state.lease);

    if (step === WorkspaceStep.Part) {
      return yield* answerWorkspaceFile({ ...input, folder });
    }

    const result = Deferred.makeUnsafe<ServedAnswer, WorkspaceFailed>();

    state.job = Option.some({ step, archiveMode, result });

    const retainFreeze: (freeze: FreezeLease) => void = (freeze) => {
      state.freeze = Option.some(freeze);
    };

    const job = completeWorkspaceJob({
      ...input,
      folder,
      settings,
      result,
      ownedProcessGroups,
      retainFreeze,
      baselineCache,
      onRestorePhase,
    });

    const fiber = yield* FiberSet.run(fibers, job);

    state.fiber = Option.some(fiber);

    return PENDING;
  }, Effect.scoped);

  return { answer };
}

const CheckpointLease = Schema.OptionFromUndefinedOr(
  Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
);

const checkpointLease = Effect.fn('checkpointLease')(function* ({
  generation,
  step,
  request,
}: WorkspaceRequest): Effect.fn.Return<Option.Option<number>, WorkspaceFailed> {
  const lease = yield* Schema.decodeUnknownEffect(CheckpointLease)(
    request.headers[HttpHeader.MechaneCheckpointLease],
  ).pipe(Effect.mapError((cause) => new WorkspaceFailed({ generation, step, reason: cause.message })));

  if (step === WorkspaceStep.Checkpoint && Option.isNone(lease)) {
    return yield* new WorkspaceFailed({ generation, step, reason: 'workspace checkpoint has no lease' });
  }

  return lease;
});

type ReserveTransfer = (input: WorkspaceRequest) => Effect.Effect<boolean, never, Scope.Scope>;

// A disconnected PUT may still be reading its body or publishing a part when its replacement arrives.
function workspaceTransferFence(): ReserveTransfer {
  const active = new Set<number>();
  const state = { isExclusive: false };

  function admit({ step, part }: WorkspaceRequest): boolean {
    if (state.isExclusive) {
      return false;
    }

    if (step !== WorkspaceStep.Part) {
      state.isExclusive = active.size === 0;

      return state.isExclusive;
    }

    if (active.has(part)) {
      return false;
    }

    active.add(part);

    return true;
  }

  return Effect.fn('reserveTransfer')(function* (
    input: WorkspaceRequest,
  ): Effect.fn.Return<boolean, never, Scope.Scope> {
    const { step, part, request } = input;

    if (step === WorkspaceStep.Part && request.method === HttpMethod.Get) {
      return !active.has(part);
    }

    return yield* Effect.acquireRelease(
      Effect.sync(() => admit(input)),
      (admitted) =>
        Effect.sync(() => {
          if (admitted && step === WorkspaceStep.Part) {
            active.delete(part);
          } else if (admitted) {
            state.isExclusive = false;
          }
        }),
    );
  });
}

type KnownJobInput = Pick<WorkspaceRequest, 'generation' | 'step' | 'archiveMode'> & {
  readonly ledger: ExecutionLedger;
  readonly job: WorkspaceJob;
};

const answerKnownJob = Effect.fn('answerKnownJob')(function* ({
  job,
  ledger,
  generation,
  step,
  archiveMode,
}: KnownJobInput): Effect.fn.Return<ServedAnswer, WorkspaceFailed> {
  if (job.step !== step || job.archiveMode !== archiveMode) {
    return yield* generationConflict({
      generation,
      step,
      reason: 'workspace generation already names another operation',
    });
  }

  if (!Deferred.isDoneUnsafe(job.result)) {
    return PENDING;
  }

  const answer = yield* Deferred.await(job.result);

  if (step === WorkspaceStep.Checkpoint && archiveMode !== ArchiveMode.Drain && answer.status === HttpStatusCode.Ok) {
    ledger.resume();
  }

  return answer;
});
