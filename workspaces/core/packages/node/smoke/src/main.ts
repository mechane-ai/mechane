import { runStackProgram } from '@mechane/stack';
import type { StackOptions } from '@mechane/stack';
import { join } from 'node:path';
import { CATALOG, LOCAL_EVALS } from './catalog.ts';
import { runScenarios, selectScenarios, writeCatalogSummary, writeFamilies } from './run-scenarios.ts';
import { scenarioNeedsContainer } from './scenario-needs-container.ts';
import { smokeSettings } from './settings.ts';

const UNUSED_SANDBOX_ORIGIN = 'http://127.0.0.1:1';
const UNUSED_SANDBOX_KEY = 'unused-local-sandbox-key';

async function main(): Promise<void> {
  const settings = smokeSettings();

  if (settings.isCatalogSummaryOnly) {
    writeCatalogSummary({ catalog: CATALOG });

    return;
  }

  const { match, family } = settings;
  const catalog = selectScenarios({ catalog: family === 'evals' ? LOCAL_EVALS : CATALOG, match, family });

  if (settings.isFamilyListOnly) {
    writeFamilies({ catalog });

    return;
  }

  const needsContainer = catalog.some(scenarioNeedsContainer);

  const options: StackOptions = (() => {
    const shared: StackOptions = {
      mode: 'ephemeral',
      providers: { model: 'fixture', github: 'fixture' },
      sandbox: 'container',
      nodeExecutable: settings.nodeExecutable,
    };

    const containerFree = {
      sandbox: 'configured' as const,
      environment: {
        ...settings.inherited,
        MECHANE_SANDBOX_ORIGIN: UNUSED_SANDBOX_ORIGIN,
        MECHANE_SANDBOX_SERVICE_KEY: UNUSED_SANDBOX_KEY,
      },
    };

    if (settings.artifacts === undefined) {
      const isConsoleDevelopment = catalog.some((scenario) => scenario.family === 'console');

      if (!needsContainer) {
        return { ...shared, ...containerFree, isSource: true, isConsoleDevelopment };
      }

      return { ...shared, isSource: true, isConsoleDevelopment, reuseGuest: settings.reuseGuest };
    }

    const artifactBase = {
      ...shared,
      isSource: false,
      serverEntry: join(settings.artifacts.directory, 'worker.js'),
      assetsDirectory: join(settings.artifacts.directory, 'console'),
      cli: { command: settings.artifacts.cliExecutable, args: [] },
    };

    if (!needsContainer) {
      return { ...artifactBase, ...containerFree };
    }

    if (settings.artifacts.guestImage === undefined) {
      throw new Error('Container-backed artifact smoke scenarios require --guest-image');
    }

    return { ...artifactBase, sandboxImage: settings.artifacts.guestImage };
  })();

  await runStackProgram({
    options,
    run: async ({ stack }) => {
      await runScenarios({ stack, catalog });
    },
  });

  if (settings.match === undefined && settings.family === undefined) {
    writeCatalogSummary({ catalog });
  }
}

await main();
