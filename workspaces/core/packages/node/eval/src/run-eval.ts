import { Micros } from '@mechane/records';
import { Array, Effect, Exit, Option, Result, Semaphore } from 'effect';
import type { Scope } from 'effect';
import { EvalRoleStatus } from './application-schemas.ts';
import type { EvalCaseDefinition, EvalManifest, EvidenceRecord, RoleRecord } from './application-schemas.ts';
import type {
  EvalTarget,
  EvalTrialSnapshot,
  ResolvedEvalSuite,
  RoleContext,
  RunApplicationEvalInput,
  SavedEval,
} from './application-types.ts';
import { captureEvalResult } from './capture-eval-result.ts';
import { cleanupTrial } from './cleanup/cleanup-trial.ts';
import { EvalOutcome, EvalRole } from './constants.ts';
import { createEvidenceRecord } from './create-evidence-record.ts';
import {
  AllowanceExhausted,
  EvalAdapterFailed,
  EvalAdapterOperation,
  EvalManifestMissing,
  PlanChanged,
} from './errors.ts';
import { failOnInterrupt } from './fail-on-interrupt.ts';
import { gradeEvidence } from './judge/grade-evidence.ts';
import { replySuite } from './judge/reply-suite.ts';
import { freezeApplicationManifest, resolveEvalSuite } from './plan-application.ts';
import { readSuite } from './read-suite.ts';
import { DEFAULT_INSPECTION_OPTIONS, evalInspection } from './report/eval-inspection.ts';
import { inspectionLines } from './report/inspection-lines.ts';
import type { EvalInspection } from './report/inspection-schemas.ts';
import { applicationStore, ensureFreshApplicationStore, readEval } from './store/application-store.ts';
import type { ApplicationStore } from './store/application-store.ts';
import { digestManifest } from './store/encode-eval-records.ts';
import { holdApplicationStore } from './store/hold-application-store.ts';
import { recordTrialFailure } from './store/record-trial-failure.ts';
import { runRole } from './trial/run-role.ts';
import type { EvalRunFailure, WriteProgress } from './types.ts';
import { validateTargetOrigin } from './validate-target-origin.ts';

type EvalProjection = { readonly saved: SavedEval; readonly report: EvalInspection };

type EvalRun = EvalProjection & { readonly outcome: EvalOutcome; readonly lines: ReadonlyArray<string> };

type EvalWorkInput = RunApplicationEvalInput & { readonly isResume: boolean };

type RunApplicationTrialInput = {
  readonly suite: ResolvedEvalSuite;
  readonly evalCase: EvalCaseDefinition;
  readonly judges: Semaphore.Semaphore;
  readonly context: RoleContext;
};

type EvalProjectionInput = { readonly store: ApplicationStore };

type CleanupEvalInput = {
  readonly target: EvalTarget;
  readonly outFolder: string;
  readonly writeProgress: WriteProgress;
};

type RunReplyEvalInput = CleanupEvalInput & { readonly suiteFile: string };

type ValidateSavedInput = {
  readonly saved: EvalManifest;
  readonly suite: ResolvedEvalSuite;
  readonly target: EvalTarget;
  readonly path: string;
};

type PreflightAllowanceInput = {
  readonly store: ApplicationStore;
  readonly manifest: EvalManifest;
  readonly target: EvalTarget;
};

const ROLES_PER_TRIAL = 2;
const TRIAL_CONCURRENCY = 3;
const JUDGE_CONCURRENCY = 2;

/** Run a frozen suite in a fresh directory, preserving each completed stage independently. */
export const runEval = Effect.fn('runEval')(function* (
  input: RunApplicationEvalInput,
): Effect.fn.Return<EvalRun, EvalRunFailure> {
  const program = evalWork({ ...input, isResume: false });

  return yield* failOnInterrupt({ program, outFolder: input.outFolder });
});

/** Resume only missing stages with the original identities, inputs, and deadlines. */
export const resumeEval = Effect.fn('resumeEval')(function* (
  input: RunApplicationEvalInput,
): Effect.fn.Return<EvalRun, EvalRunFailure> {
  const program = evalWork({ ...input, isResume: true });

  return yield* failOnInterrupt({ program, outFolder: input.outFolder });
});

/** Adapt the reply suite format to the shared execution and structured-grading lifecycle. */
export const runReplyEval = Effect.fn('runReplyEval')(function* ({
  suiteFile,
  target,
  outFolder,
  writeProgress,
}: RunReplyEvalInput): Effect.fn.Return<EvalRun, EvalRunFailure> {
  const definition = yield* readSuite({ path: suiteFile });
  const suite = yield* replySuite({ suite: definition });
  const store = applicationStore({ outFolder });
  const saved = yield* store.manifest.read();
  const input = { suite, target, outFolder, writeProgress };

  if (Option.isSome(saved)) {
    return yield* resumeEval(input);
  }

  return yield* runEval(input);
});

const evalWork = Effect.fn('evalWork')(function* ({
  suite: configuredSuite,
  target,
  outFolder,
  writeProgress,
  isResume,
}: EvalWorkInput): Effect.fn.Return<EvalRun, EvalRunFailure, Scope.Scope> {
  yield* holdApplicationStore({ outFolder });

  const store = applicationStore({ outFolder });
  const saved = yield* store.manifest.read();

  if (isResume && Option.isNone(saved)) {
    return yield* new EvalManifestMissing({ outFolder });
  }

  if (!isResume && Option.isSome(saved)) {
    return yield* new EvalAdapterFailed({
      operation: EvalAdapterOperation.StartEval,
      reason: 'The output directory already contains a run; use resume',
    });
  }

  if (!isResume) {
    yield* ensureFreshApplicationStore({ outFolder });
  }

  const suite = yield* resolveEvalSuite({ suite: configuredSuite });

  if (Option.isSome(saved)) {
    yield* validateSaved({ saved: saved.value, suite, target, path: store.manifest.path });

    const records = yield* readEval({ outFolder });

    if (records.trials.every((snapshot) => hasFinishedTrial({ snapshot }))) {
      return yield* finishEval({ store });
    }
  }

  const manifest = yield* freezeApplicationManifest({ store, suite, target });

  yield* preflightAllowance({ store, manifest, target });

  writeProgress({
    line: `Selected ${manifest.trials.length} trials; maximum planned role envelope ${manifest.trials.length * ROLES_PER_TRIAL * suite.definition.bounds.roleCapMicros} micros`,
  });

  // Interrupted or failed work can leave new stage files beyond the last published projection.
  yield* Effect.acquireRelease(Effect.void, (_, exit) => {
    if (Exit.isFailure(exit)) {
      return saveEvalProjection({ store }).pipe(Effect.orDie);
    }

    return Effect.void;
  });

  const records = yield* readEval({ outFolder });
  const pendingTrials = records.trials.filter((snapshot) => !hasFinishedTrial({ snapshot }));

  // Tool adapters can own a shared external fixture. Keep those suites serial.
  const width = manifest.definition.tools.length === 0 ? TRIAL_CONCURRENCY : 1;
  const judges = yield* Semaphore.make(JUDGE_CONCURRENCY);

  const runPending = Effect.fn('runPending')(function* ({
    trial,
  }: EvalTrialSnapshot): Effect.fn.Return<void, EvalRunFailure> {
    const files = store.trial({ trialId: trial.id });

    const context: RoleContext = {
      target,
      bounds: manifest.definition.bounds,
      trialId: trial.id,
      files,
      writeProgress,
    };

    const selectedCase = manifest.definition.cases.find((candidate) => candidate.id === trial.caseId);
    const evalCase = Option.fromUndefinedOr(selectedCase);

    if (Option.isNone(evalCase)) {
      return yield* new EvalAdapterFailed({
        operation: EvalAdapterOperation.ReadFrozenCase,
        reason: 'The manifest trial names no frozen case',
      });
    }

    const program = runApplicationTrial({ suite, evalCase: evalCase.value, context, judges });
    const result = yield* captureEvalResult({ program });

    if (Result.isFailure(result)) {
      const reason = String(result.failure);

      yield* recordTrialFailure({ files, failure: { stage: 'trial', tag: result.failure._tag, reason } });

      writeProgress({ line: `Trial ${trial.id}: incomplete (${result.failure._tag})` });
    }
  });

  // Only the run owner writes projections. Drain trial scopes (including cleanup)
  // before reading their files or admitting the next batch.
  const batches = Array.chunksOf(pendingTrials, width);
  for (const [index, batch] of batches.entries()) {
    yield* Effect.forEach(batch, runPending, { concurrency: width, discard: true });
    if (index + 1 < batches.length) {
      yield* saveEvalProjection({ store });
    }
  }

  return yield* finishEval({ store });
}, Effect.scoped);

const runApplicationTrial = Effect.fn('runApplicationTrial')(function* ({
  suite,
  evalCase,
  context,
  judges,
}: RunApplicationTrialInput): Effect.fn.Return<void, EvalRunFailure, Scope.Scope> {
  yield* Effect.acquireRelease(Effect.void, () => cleanupTrial({ context }).pipe(Effect.orDie));

  const savedSubject = yield* context.files.subject.read();

  const openSubject = Effect.fn('openSubject')(function* (): Effect.fn.Return<RoleRecord, EvalRunFailure, Scope.Scope> {
    if (Option.isSome(savedSubject)) {
      return savedSubject.value;
    }

    const observations = yield* context.files.readObservations();

    const opening = suite.openEnvironment({ visible: evalCase.visible, observations });

    const environment = yield* Effect.acquireRelease(opening, (opened) =>
      opened.release.pipe(
        Effect.catchTags({
          EvalAdapterFailed: (failure) =>
            recordTrialFailure({
              files: context.files,
              failure: { stage: 'cleanup', tag: failure._tag, reason: failure.message },
            }).pipe(Effect.orDie),
        }),
      ),
    );

    context.writeProgress({ line: `Trial ${context.trialId}: subject` });

    const selectedEnvironment = Option.some(environment);

    return yield* runRole({
      context,
      role: EvalRole.Subject,
      settings: suite.definition.subject,
      text: evalCase.input,
      tools: suite.definition.tools,
      environment: selectedEnvironment,
    });
  });

  const subject = yield* openSubject();
  const previousEvidence = yield* context.files.evidence.read();

  const freezeEvidence = Effect.fn('freezeEvidence')(function* (): Effect.fn.Return<EvidenceRecord, EvalRunFailure> {
    if (Option.isSome(previousEvidence)) {
      return previousEvidence.value;
    }

    const observations = yield* context.files.readObservations();
    const collected = yield* suite.collectEvidence({ visible: evalCase.visible, observations, subject });
    const encoded = JSON.stringify(collected);

    if (Buffer.byteLength(encoded) > context.bounds.maxEvidenceBytes) {
      return yield* new EvalAdapterFailed({
        operation: EvalAdapterOperation.FreezeEvidence,
        reason: 'The evidence exceeds the frozen byte bound',
      });
    }

    const complete = collected.isComplete && subject.isEvidenceComplete && subject.status === EvalRoleStatus.Completed;
    const record = createEvidenceRecord({ evidence: { ...collected, isComplete: complete } });

    yield* context.files.evidence.create({ record });

    return record;
  });

  const evidence = yield* freezeEvidence();

  context.writeProgress({ line: `Trial ${context.trialId}: judge` });

  const grade = yield* gradeEvidence({ suite, evidence, rubric: evalCase.rubric, context }).pipe(
    Semaphore.withPermits(judges, 1),
  );
  const savedGrade = yield* context.files.grade.read();

  if (Option.isNone(savedGrade)) {
    yield* context.files.grade.create({ record: grade });
  }
}, Effect.scoped);

const preflightAllowance = Effect.fn('preflightAllowance')(function* ({
  store,
  manifest,
  target,
}: PreflightAllowanceInput): Effect.fn.Return<void, EvalRunFailure> {
  const pending = { roles: 0 };

  for (const trial of manifest.trials) {
    const files = store.trial({ trialId: trial.id });

    const subjectIntent = yield* files.subjectIntent.read();
    const judgeIntent = yield* files.judgeIntent.read();

    if (Option.isNone(subjectIntent)) {
      pending.roles += 1;
    }

    if (Option.isNone(judgeIntent)) {
      pending.roles += 1;
    }
  }

  if (pending.roles === 0) {
    return;
  }

  const { token, workspaceId } = target.access;
  const allowance = yield* target.call({ name: 'showAllowance', input: { workspaceId }, credential: token });
  const neededMicros = Micros.make(pending.roles * manifest.definition.bounds.roleCapMicros);
  const difference = allowance.dailyAllowanceMicros - allowance.committedMicros;
  const availableMicros = Math.max(0, difference);
  const remainingMicros = Micros.make(availableMicros);

  if (neededMicros > remainingMicros) {
    return yield* new AllowanceExhausted({ day: allowance.day, neededMicros, remainingMicros });
  }
});

const validateSaved = Effect.fn('validateSaved')(function* ({
  saved,
  suite,
  target,
  path,
}: ValidateSavedInput): Effect.fn.Return<void, EvalRunFailure> {
  const proposed = {
    version: saved.version,
    definition: suite.definition,
    target: {
      ...saved.target,
      kind: target.kind,
      origin: target.origin.origin,
      workspaceId: target.access.workspaceId,
      artifactIdentity: target.artifactIdentity,
    },
  };

  const savedDigest = digestManifest({ manifest: saved });
  const plannedDigest = digestManifest({ manifest: proposed });

  if (savedDigest !== plannedDigest) {
    return yield* new PlanChanged({ path, savedDigest, plannedDigest });
  }
});

type HasFinishedTrialInput = { readonly snapshot: EvalTrialSnapshot };

function hasFinishedTrial({ snapshot }: HasFinishedTrialInput): boolean {
  const last = Array.last(snapshot.cleanup);

  return Option.isSome(snapshot.grade) && Option.isSome(last) && last.value.isComplete;
}

const finishEval = Effect.fn('finishEval')(function* ({
  store,
}: EvalProjectionInput): Effect.fn.Return<EvalRun, EvalRunFailure> {
  const projection = yield* saveEvalProjection({ store });
  const outcome = evalOutcome({ report: projection.report });
  const lines = inspectionLines({ inspection: projection.report });

  return { ...projection, outcome, lines };
});

const saveEvalProjection = Effect.fn('saveEvalProjection')(function* ({
  store,
}: EvalProjectionInput): Effect.fn.Return<EvalProjection, EvalRunFailure> {
  const saved = yield* readEval({ outFolder: store.outFolder });

  const report = evalInspection({ saved, ...DEFAULT_INSPECTION_OPTIONS });

  yield* store.saveProjection({ projection: report });

  return { saved, report };
});

function evalOutcome({ report }: Pick<EvalRun, 'report'>): EvalOutcome {
  if (report.completion.isComplete) {
    return EvalOutcome.Completed;
  }

  return EvalOutcome.Incomplete;
}

/** Retry cancellation and resource release without running subjects or judges. */
export const cleanupEval = Effect.fn('cleanupEval')(function* ({
  target,
  outFolder,
  writeProgress,
}: CleanupEvalInput): Effect.fn.Return<SavedEval, EvalRunFailure, Scope.Scope> {
  yield* validateTargetOrigin(target);

  yield* holdApplicationStore({ outFolder });

  const saved = yield* readEval({ outFolder });
  const store = applicationStore({ outFolder });

  if (
    saved.manifest.target.origin !== target.origin.origin ||
    saved.manifest.target.workspaceId !== target.access.workspaceId
  ) {
    return yield* new EvalAdapterFailed({
      operation: EvalAdapterOperation.CleanEval,
      reason: 'Cleanup requires the recorded target origin and workspace',
    });
  }

  for (const trial of saved.manifest.trials) {
    const context: RoleContext = {
      target,
      bounds: saved.manifest.definition.bounds,
      trialId: trial.id,
      files: store.trial({ trialId: trial.id }),
      writeProgress,
    };

    yield* cleanupTrial({ context });
  }

  const { saved: finished } = yield* saveEvalProjection({ store });

  return finished;
}, Effect.scoped);
