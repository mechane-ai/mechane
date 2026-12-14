import { Effect } from 'effect';
import { mkdir } from 'node:fs/promises';
import { CORE_FOLDER, DistributionStep } from '../constants.ts';
import { DistributionFailed } from '../errors.ts';
import { createParentFolder } from '../files/create-parent-folder.ts';
import { runCommand } from '../files/run-command.ts';
import type { ArtifactReceipt } from '../schemas.ts';
import type { DistributionInput } from '../types.ts';
import { verifyDistribution } from '../verify/verify-distribution.ts';
import { buildCliAssets } from './build-cli-assets.ts';
import { installationManifest } from './installation-manifest.ts';
import { packageModule } from './package-module.ts';
import { packageProviderSetup } from './package-provider-setup.ts';
import { prepareGuest } from './prepare-guest.ts';
import { readPublicSource } from './read-public-source.ts';
import { writeReceipt } from './write-receipt.ts';

/** Candidate construction is the only phase allowed to compile application bytes. */
export const buildDistribution = Effect.fn('buildDistribution')(function* ({
  settings,
}: DistributionInput): Effect.fn.Return<ArtifactReceipt, DistributionFailed> {
  const commit = yield* readPublicSource({ settings });

  yield* createOutputFolder({ settings });

  // Only the guest archive depends on the generated guest bundles. Join every build before reading Worker output.
  const { prepared, providerSetup, cliAssets } = yield* Effect.all(
    {
      prepared: prepareGuest({ settings }),
      server: runCommand({ command: 'mise', args: ['-C', CORE_FOLDER, 'run', 'build:server'], settings }),
      cliAssets: buildCliAssets({ settings, commit }),
      providerSetup: packageProviderSetup({ settings }),
    },
    { concurrency: 3 },
  );

  const { guest } = prepared;
  const manifest = yield* installationManifest({ commit, isPreview: false, guest });
  const moduleAssets = yield* packageModule({ settings, manifest, providerSetup });
  const unchanged = yield* readPublicSource({ settings });

  if (unchanged !== commit) {
    return yield* new DistributionFailed({
      step: DistributionStep.Source,
      reason: 'public source changed during the build',
    });
  }

  const guestAsset = { name: guest.name, sha256: guest.sha256, bytes: guest.bytes };
  const assets = [guestAsset, prepared.provenance, ...moduleAssets, ...cliAssets, providerSetup];

  yield* writeReceipt({ folder: settings.folder, commit, assets });

  return yield* verifyDistribution({ settings });
});

const createOutputFolder = Effect.fn('createOutputFolder')(function* ({
  settings,
}: DistributionInput): Effect.fn.Return<void, DistributionFailed> {
  yield* createParentFolder({ path: settings.folder });

  yield* Effect.tryPromise({
    try: () => mkdir(settings.folder, { recursive: false }),
    catch: (cause) => new DistributionFailed({ step: DistributionStep.Write, reason: String(cause) }),
  });
});
