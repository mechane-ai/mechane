import { checkBoundaries } from '@mechane/boundaries';
import {
  heldFindings,
  parsedSources,
  proposedRules,
  raisedCounts,
  ratchetRules,
  standardMessage,
  strayBaselines,
  trackedFiles,
  workspaceMembers,
} from '@mechane/checks-kernel';
import type { CheckInput, ChecksFailure, Finding, InputUnreadable, Member } from '@mechane/checks-kernel';
import { checkLocks } from '@mechane/locks';
import type { ParsedSource } from '@mechane/modules';
import { heldNormalizers, normalizerSites } from '@mechane/normalizers';
import { checkDocuments, checkPins, checkSource, orphanFindings, ownedSites } from '@mechane/owned-rules';
import { RuleTool } from '@mechane/rule-shapes';
import { Effect, Option } from 'effect';
import { distinctFindings } from './distinct-findings.ts';
import { exampleFindings } from './examples/example-findings.ts';

/** The owned check that reports a baseline no ratchet declares. */
const BASELINES_CHECK = 'baselines';

/** What a stray baseline's finding asks for. */
const STRAY_BASELINE_MESSAGE =
  'Delete this baseline, such as `mise run fix` does, since no ratchet declares its rule (AS-05)';

/** One owned check: it reads its inputs and returns every violation it finds. */
type Check = (input: CheckInput) => Effect.Effect<ReadonlyArray<Finding>, ChecksFailure>;

/**
 * The branch whose merge base caps every ratchet's baseline, the variables the checks' children inherit, and whether
 * rule examples run.
 */
type RunChecksInput = {
  readonly baseBranch: string;
  readonly inherited: Readonly<Record<string, string>>;
  readonly includeExamples: boolean;
};

/** The members, and every parsed file of theirs. */
type OwnedFindingsInput = { readonly members: ReadonlyArray<Member>; readonly sources: ReadonlyArray<ParsedSource> };

/** The rule tools whose ratchet findings come from the owned and normalizer runs. */
const OWNED_RATCHET_TOOLS: ReadonlySet<RuleTool> = new Set([RuleTool.Owned, RuleTool.Normalizer]);

/** The members, inherited variables, and whether rule examples run in this check. */
type SelectedExampleFindingsInput = {
  readonly includeExamples: boolean;
  readonly members: ReadonlyArray<Member>;
  readonly inherited: Readonly<Record<string, string>>;
};

/** Runs rule example checks when requested, skipping them for browser-only runs where no rules changed. */
const selectedExampleFindings = Effect.fn('selectedExampleFindings')(function* ({
  includeExamples,
  members,
  inherited,
}: SelectedExampleFindingsInput): Effect.fn.Return<ReadonlyArray<Finding>, ChecksFailure> {
  if (!includeExamples) {
    return [];
  }

  return yield* exampleFindings({ members, inherited });
});

/** Every owned check; each enforces declared values that no installed tool checks. */
const CHECKS: ReadonlyArray<Check> = [checkBoundaries, checkDocuments, checkPins];

/** The findings of the owned rules and of each normalizer not proposed, with each ratchet held to its baseline. */
const ownedFindings = Effect.fn('ownedFindings')(function* ({
  members,
  sources,
}: OwnedFindingsInput): Effect.fn.Return<ReadonlyArray<Finding>, InputUnreadable> {
  const owned = yield* ownedSites({ sources });
  const normalized = yield* normalizerSites({ rules: heldNormalizers(), members, sources });
  const ratchets = ratchetRules().filter(({ tool }) => OWNED_RATCHET_TOOLS.has(tool));

  return yield* heldFindings({
    sites: [...owned, ...normalized],
    ratchets,
    proposed: proposedRules(),
    scope: Option.none(),
  });
});

/**
 * Reads the members and tracked files once, parses each source file once, and runs every owned check on them. It runs
 * each owned rule on its examples, and a normalizer's dry run once its rule is not proposed. It holds each ratchet to
 * its baseline and the merge base's, and finds each stray baseline.
 */
export const runChecks = Effect.fn('runChecks')(function* ({
  baseBranch,
  inherited,
  includeExamples,
}: RunChecksInput): Effect.fn.Return<ReadonlyArray<Finding>, ChecksFailure> {
  const members = yield* workspaceMembers();
  const files = yield* trackedFiles({ inherited });
  const sources = yield* parsedSources({ members });

  const groups = yield* Effect.forEach(CHECKS, (check) => check({ members, files, sources }), {
    concurrency: CHECKS.length,
  });

  const locks = yield* checkLocks({ members, files, sources });
  const ratchets = ratchetRules();
  const held = yield* ownedFindings({ members, sources });
  const raised = yield* raisedCounts({ ratchets, baseBranch, inherited });
  const strays = yield* strayBaselines({ ratchets });
  const examples = yield* selectedExampleFindings({ includeExamples, members, inherited });
  const checked = [...groups.flat(), ...locks, ...orphanFindings({ members, files }), ...checkSource({ sources })];

  /** A check's finding, its message ended with its rule's standard. */
  const standardFinding: (finding: Finding) => Finding = (finding) => ({
    ...finding,
    message: standardMessage({ rule: finding.check, message: finding.message }),
  });

  return distinctFindings({
    findings: [
      ...checked.map(standardFinding),
      ...held,
      ...raised,
      ...examples,
      ...strays.map((path) => ({ check: BASELINES_CHECK, location: path, message: STRAY_BASELINE_MESSAGE })),
    ],
  });
});
