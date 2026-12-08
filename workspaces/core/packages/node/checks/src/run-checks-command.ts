import { changedFiles } from '@mechane/boundaries';
import { mergeBaselines, runLint } from '@mechane/checks-kernel';
import type { ChecksFailure, Finding } from '@mechane/checks-kernel';
import { appendLocks } from '@mechane/locks';
import { Effect } from 'effect';
import { resolve } from 'node:path';
import { ChecksCommand } from './constants.ts';
import { compareFingerprint } from './fingerprint/compare-fingerprint.ts';
import { fingerprintLines } from './fingerprint/fingerprint-lines.ts';
import { recordFingerprint } from './fingerprint/record-fingerprint.ts';
import { applyFixes } from './fixers/apply-fixes.ts';
import { applyNormalizers } from './fixers/apply-normalizers.ts';
import { loadChecksSettings } from './load-checks-settings.ts';
import { measureRules } from './measure/measure-rules.ts';
import { runChecks } from './run-checks.ts';
import { affectedChecks, runAffectedChecks, runQualifiedTarget } from './selection/qualification.ts';
import { tightenBaselines } from './tighten-baselines.ts';
import type { ChecksSettings } from './types.ts';
import { writeLines } from './write-lines.ts';

/** What one command runs with the settings its command line and environment give. */
type CommandRun = (settings: ChecksSettings) => Effect.Effect<ReadonlyArray<Finding>, ChecksFailure>;

/** The lines a command prints as its result. */
type PrintedInput = { readonly lines: Effect.Effect<ReadonlyArray<string>, ChecksFailure> };

/** Writes the lines a command prints as its result; such a command finds nothing. */
const printed = Effect.fn('printed')(function* ({
  lines,
}: PrintedInput): Effect.fn.Return<ReadonlyArray<Finding>, ChecksFailure> {
  writeLines({ lines: yield* lines });

  return [];
});

/**
 * What each command runs with the settings its command line and environment give. A command that prints its result, the
 * fingerprint or the changed set, finds nothing.
 */
const COMMAND_RUNS: Readonly<Record<ChecksCommand, CommandRun>> = {
  [ChecksCommand.Check]: ({ baseBranch, inherited }) => runChecks({ baseBranch, inherited, includeExamples: true }),
  [ChecksCommand.CheckBrowser]: ({ baseBranch, inherited }) =>
    runChecks({ baseBranch, inherited, includeExamples: false }),
  [ChecksCommand.Lint]: ({ paths, inherited }) => runLint({ paths, inherited }),
  [ChecksCommand.Tighten]: ({ baseBranch, inherited }) => tightenBaselines({ baseBranch, inherited }),
  [ChecksCommand.Merge]: ({ paths }) => mergeBaselines({ paths }),
  [ChecksCommand.Fingerprint]: ({ inherited }) => {
    const lines = fingerprintLines({ inherited });

    return printed({ lines });
  },
  [ChecksCommand.Record]: ({ inherited }) => recordFingerprint({ inherited }),
  [ChecksCommand.Compare]: ({ inherited }) => compareFingerprint({ inherited }),
  [ChecksCommand.Changed]: ({ baseBranch, inherited }) => {
    const lines = changedFiles({ baseBranch, inherited, checkedMetadata: [] });

    return printed({ lines });
  },
  [ChecksCommand.LintAffected]: Effect.fn('lintAffected')(function* ({
    baseBranch,
    inherited,
    paths,
  }: ChecksSettings): Effect.fn.Return<ReadonlyArray<Finding>, ChecksFailure> {
    const files = yield* changedFiles({ baseBranch, inherited, checkedMetadata: paths });
    const lintPaths = files.map((path) => resolve(path));

    if (paths.length > 0 && lintPaths.length === 0) {
      return [];
    }

    return yield* runLint({ paths: lintPaths, inherited });
  }),
  [ChecksCommand.Affected]: ({ inherited }) => {
    const lines = affectedChecks({ inherited });

    return printed({ lines });
  },
  [ChecksCommand.RunAffected]: ({ inherited }) => runAffectedChecks({ inherited }),
  [ChecksCommand.RunTarget]: ({ target, targetArguments, inherited }) =>
    runQualifiedTarget({ task: target, args: targetArguments, inherited }),
  [ChecksCommand.Measure]: ({ inherited }) => measureRules({ inherited }),
  [ChecksCommand.Lock]: () => appendLocks(),
  [ChecksCommand.Normalize]: ({ paths }) => applyNormalizers({ paths }),
  [ChecksCommand.Fix]: ({ rule, paths, inherited }) => applyFixes({ rule, paths, inherited }),
};

/** Runs the one command the command line names, with the settings it and the environment give. */
export const runChecksCommand = Effect.fn('runChecksCommand')(function* (): Effect.fn.Return<
  ReadonlyArray<Finding>,
  ChecksFailure
> {
  const settings = yield* loadChecksSettings();

  return yield* COMMAND_RUNS[settings.command](settings);
});
