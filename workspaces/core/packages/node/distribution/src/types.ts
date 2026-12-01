import type { Option } from 'effect';
import type { ShardReceipt, StaticReceipt } from './candidate/shard-schema.ts';
import type { DistributionMode, QualificationCoverage } from './constants.ts';
import type { ArtifactQualification } from './qualification.ts';
import type { Artifact, ArtifactReceipt } from './schemas.ts';

export type GuestReuseSelection = { readonly folder: string; readonly qualificationSha256: string };

/** Controls which candidate asset subsets a partial qualification worker verifies before canonical sealing. */
export type VerificationScope = 'complete' | 'core' | 'runtime' | 'without-guest';

/** The chosen output folder and the environment allowed into build tools. */
export type DistributionSettings = {
  readonly mode: DistributionMode;
  readonly folder: string;
  readonly inherited: Readonly<Record<string, string>>;
  readonly nodeExecutable: string;
  readonly argument?: string | undefined;
  readonly shardTarget?: string | undefined;
  readonly ciQualification?: QualificationCoverage | undefined;
  readonly reuseGuest: Option.Option<GuestReuseSelection>;
  readonly infrastructureReleaseBase?: string | undefined;
};

/** Settings shared by the distribution command implementations. */
export type DistributionInput = { readonly settings: DistributionSettings };
/** A local artifact or source file selected by the caller. */
export type PathInput = { readonly path: string };
/** The measured size and SHA-256 digest of a regular file. */
export type FileDigest = Omit<Artifact, 'name'>;
/** An offline module staging result that cannot be published as a release. */
export type PreviewResult = { readonly folder: string; readonly is_preview: true };

/** The result printed by a release command or an offline module preview. */
export type DistributionResult = ArtifactReceipt | PreviewResult | ArtifactQualification | ShardReceipt | StaticReceipt;
