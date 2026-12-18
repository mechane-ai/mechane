import { Effect } from 'effect';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DistributionStep } from '../constants.ts';
import { DistributionFailed } from '../errors.ts';
import type { ArtifactQualification } from '../qualification.ts';
import type { DistributionInput } from '../types.ts';
import {
  sealCandidateQualification,
  verifyAcceptanceCandidate,
  verifyCandidateUnchanged,
} from './candidate-context.ts';
import { runCandidateChecks } from './run-candidate-checks.ts';

/** Seal fresh artifacts only. A package seal cannot stand in for a local runtime exercise. */
export const acceptDistribution = Effect.fn('acceptDistribution')(function* ({
  settings,
}: DistributionInput): Effect.fn.Return<ArtifactQualification, DistributionFailed> {
  const candidate = yield* verifyAcceptanceCandidate({ settings });
  if (existsSync(join(settings.folder, 'qualification.json'))) {
    return yield* new DistributionFailed({
      step: DistributionStep.Verify,
      reason: 'use verify-qualified for a sealed candidate or accept a fresh copy of the build',
    });
  }

  const checked = yield* Effect.tryPromise({
    try: () =>
      runCandidateChecks({
        settings,
        receipt: candidate.receipt,
        manifest: candidate.manifest,
        release: candidate.release,
      }),
    catch: (cause) => new DistributionFailed({ step: DistributionStep.Command, reason: String(cause) }),
  });

  const unchanged = yield* verifyCandidateUnchanged({ settings, candidate });

  return yield* sealCandidateQualification({ settings, candidate, unchanged, checked });
});
