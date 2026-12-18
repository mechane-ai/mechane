import { Schema, Effect } from 'effect';
import { join } from 'node:path';
import { CORE_FOLDER, DistributionMode } from '../constants.ts';
import { fileDigest } from '../files/file-digest.ts';
import type { RuntimeRelease } from '../runtime-artifact.ts';
import type { ArtifactReceipt, InstallationManifest } from '../schemas.ts';
import type { DistributionSettings } from '../types.ts';
import { CatalogSummary } from './candidate-checks.ts';
import type { CandidateChecks, CandidateLog } from './candidate-checks.ts';
import {
  checkShippedFormats,
  resolveHostCliBinary,
  executeDistributionCommand,
  inspectQualificationTools,
  prepareQualificationGuest,
  runStaticAndFormatChecks,
  sanitizeCandidateLog,
  withExtractedModule,
} from './candidate-context.ts';

const SUMMARY_PREFIX = 'SMOKE_CATALOG_SUMMARY ';

type CandidateChecksInput = {
  readonly settings: DistributionSettings;
  readonly receipt: ArtifactReceipt;
  readonly manifest: InstallationManifest;
  readonly release: RuntimeRelease;
};

/** Inspect packaged files offline. Local full acceptance also runs the native stack. */
export async function runCandidateChecks({
  settings,
  receipt,
  manifest,
  release,
}: CandidateChecksInput): Promise<CandidateChecks> {
  return await withExtractedModule<CandidateChecks>({
    settings,
    manifest,
    release,
    run: async ({ temporary, module }) => {
      const input = { settings, receipt, manifest, temporary };
      return settings.mode === DistributionMode.AcceptPackage
        ? await inspectPackage(input)
        : await exerciseRuntime({ ...input, module });
    },
  });
}

type Inspection = Omit<CandidateChecksInput, 'release'> & { readonly temporary: string };

async function inspectPackage({ settings, manifest, receipt, temporary }: Inspection): Promise<CandidateChecks> {
  const formats = await checkShippedFormats({ settings, temporary });
  const node = await Effect.runPromise(fileDigest({ path: settings.nodeExecutable }));
  return {
    logs: [formats],
    coverage: 'package',
    catalog: { count: 0, guarantees: [] },
    guestImage: manifest.guest.digest,
    cli: resolveHostCliBinary({ receipt }),
    tools: { node: { ...node, version: process.versions.node } },
  };
}

async function exerciseRuntime({
  settings,
  manifest,
  receipt,
  temporary,
  module,
}: Inspection & { readonly module: string }): Promise<CandidateChecks> {
  const sourceCheck = await executeDistributionCommand({
    settings,
    command: 'mise',
    args: ['-C', CORE_FOLDER, 'run', 'check:static'],
  });

  const staticLogs = await runStaticAndFormatChecks({ settings, module, temporary });

  await executeDistributionCommand({ settings, command: 'mise', args: ['-C', CORE_FOLDER, 'run', 'browser:install'] });

  const tools = await inspectQualificationTools({ settings });
  const { guestImageId, guestImageLog, cli } = await prepareQualificationGuest({ settings, receipt, manifest });

  const smoke = await executeDistributionCommand({
    settings,
    command: settings.nodeExecutable,
    args: [
      join(CORE_FOLDER, 'packages/node/smoke/src/main.ts'),
      '--artifact-directory',
      module,
      '--guest-image',
      guestImageId,
      '--cli-executable',
      join(settings.folder, cli),
    ],
  });

  const catalog = readCatalog(smoke);
  const logs: ReadonlyArray<CandidateLog> = [
    { name: 'qualification-static.log', contents: sanitizeCandidateLog({ contents: sourceCheck, temporary }) },
    ...staticLogs,
    { name: 'qualification-guest-image.log', contents: sanitizeCandidateLog({ contents: guestImageLog, temporary }) },
    { name: 'qualification-artifact-scenarios.log', contents: sanitizeCandidateLog({ contents: smoke, temporary }) },
  ];

  return { logs, catalog, coverage: 'full', guestImage: manifest.guest.digest, cli, tools };
}

function readCatalog(smoke: string): CatalogSummary {
  const summary = smoke.split('\n').find((line) => line.startsWith(SUMMARY_PREFIX));

  if (summary === undefined) {
    throw new Error('The complete artifact catalog did not report success');
  }

  const catalog = Schema.decodeUnknownSync(Schema.fromJsonString(CatalogSummary))(summary.slice(SUMMARY_PREFIX.length));

  if (catalog.count !== catalog.guarantees.length || new Set(catalog.guarantees).size !== catalog.count) {
    throw new Error('The artifact catalog summary is incomplete');
  }

  return catalog;
}
