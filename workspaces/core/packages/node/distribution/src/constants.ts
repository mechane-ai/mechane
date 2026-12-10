import { fileURLToPath } from 'node:url';

const CORE_URL: Readonly<URL> = new URL('../../../../', import.meta.url);
const SOURCE_URL: Readonly<URL> = new URL('../../../../../../', import.meta.url);

/** The product workspace that owns the build tasks and compatibility locks. */
export const CORE_FOLDER = fileURLToPath(CORE_URL);
/** The public repository root that supplies release provenance and notices. */
export const SOURCE_FOLDER = fileURLToPath(SOURCE_URL);

/** Installation metadata advances independently from artifact and qualification receipts. */
export const FORMAT_VERSION = 2;
export const RECEIPT_FORMAT_VERSION = 1;
export const QUALIFICATION_FORMAT_VERSION = 1;
/** The module-relative path that OpenTofu uploads as the Worker module. */
export const WORKER_FILENAME = 'worker.js';
export const ASSETS_CONFIGURATION_KEY = 'config';
/** Files every published module must include from the public infrastructure source. */
export const MODULE_SOURCE_NAMES = ['main.tf', 'outputs.tf', 'variables.tf', 'versions.tf', 'README.md'] as const;
/** Original notices accompany the compiled installation module. */
export const ARTIFACT_NOTICE_NAMES = ['LICENSE', 'NOTICE'] as const;
/** OCI's descriptor byte count, kept under its mandated wire name. */
export const OCI_SIZE_KEY = 'size';
/** The declarative state of each current SQLite Durable Object export. */
export const DURABLE_EXPORT = { type: 'durable-object', storage: 'sqlite', state: 'created' } as const;
/** Plain filenames accepted by both the artifact receipt and GitHub uploads. */
export const ASSET_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]+$/;

/** The ordered shard names partitioning the smoke scenario catalog for parallel candidate qualification. */
export const QUALIFICATION_SHARDS = [
  'auth',
  'managed-core',
  'managed-deployments',
  'managed-advanced',
  'lifecycle-context',
  'lifecycle-core',
  'lifecycle-evals',
  'lifecycle-recovery',
  'console',
  'compute-installed',
  'compute-installed-work',
  'compute-execution',
  'compute-capacity',
  'compute-browser',
  'compute-drain',
  'compute-recovery',
  'compute-restore',
] as const;

export type QualificationShard = (typeof QUALIFICATION_SHARDS)[number];

/** Shards whose scenarios do not touch the container sandbox and qualify without loading the guest image. */
export const CONTAINER_FREE_SHARDS: ReadonlySet<QualificationShard> = new Set([
  'auth',
  'managed-core',
  'managed-deployments',
  'managed-advanced',
  'lifecycle-context',
  'lifecycle-core',
  'lifecycle-evals',
  'lifecycle-recovery',
]);

export type QualificationCoverage = 'release' | 'compute' | 'full';

/** The shard that exercises browser Console flows and requires Playwright Chromium installation. */
export const CONSOLE_SHARD: QualificationShard = 'console';

/** The artifact operations available to a publisher or an offline check. */
export const DistributionMode = {
  Build: 'build',
  Candidate: 'candidate',
  Accept: 'accept',
  AcceptShard: 'accept-shard',
  AcceptStatic: 'accept-static',
  MergeQualification: 'merge-qualification',
  Verify: 'verify',
  Preview: 'preview-module',
  VerifyQualified: 'verify-qualified',
} as const;

export type DistributionMode = (typeof DistributionMode)[keyof typeof DistributionMode];

/** The operation that each distribution failure reports. */
export const DistributionStep = {
  Settings: 'read distribution settings',
  Source: 'verify public release source',
  Command: 'run release build command',
  Read: 'read distribution input',
  Write: 'write distribution artifact',
  Verify: 'verify distribution artifact',
} as const;

export type DistributionStep = (typeof DistributionStep)[keyof typeof DistributionStep];
