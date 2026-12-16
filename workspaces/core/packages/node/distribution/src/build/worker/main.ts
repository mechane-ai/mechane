import { applicationWorkerDeployment, SANDBOX_VARIABLES, SandboxProvider } from '@mechane/deployment';
import { JSON_INDENT_CHARS } from '@mechane/program';
import { GIT_OBJECT_ID_PATTERN, MediaType } from '@mechane/records';
import { RELEASE } from '@mechane/releases';
import { workerBuildOptions } from '@mechane/wrangler';
import { Record, Schema } from 'effect';
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CORE_FOLDER, SOURCE_FOLDER } from '../../constants.ts';
import { distributionNodeExecutable } from '../../load-distribution-settings.ts';
import { PostgresMigrations, RUNTIME_OUTPUT_FOLDER } from '../../runtime-artifact.ts';
import type { RuntimeBuild } from '../../runtime-artifact.ts';
import { writeDependencyNotices } from '../dependency-notices.ts';

const packageUrl: Readonly<URL> = new URL('../../../../../worker/server/', import.meta.url);
const packageDirectory = fileURLToPath(packageUrl);
const outputDirectory = RUNTIME_OUTPUT_FOLDER;

const requireBanner =
  "import { createRequire as createMechaneRequire } from 'node:module';\nconst require = createMechaneRequire(import.meta.url);";

const REQUIRED_EXPORTS = [
  'default',
  'MechObject',
  'AgentSlotObject',
  'SessionObject',
  'SandboxObject',
  'MachineObject',
  'EgressGateway',
] as const;

const SOURCE_TIMEOUT_MS = 10_000;

async function writeWorkerConfiguration(): Promise<void> {
  const configuration = applicationWorkerDeployment({
    name: 'mechane',
    entry: '.output/worker.js',
    assetsDirectory: '.output/console',
    sandbox: { image: '../../node/guest/image/Dockerfile', bucketName: 'mechane-local-sandbox-files' },
    variables: {
      [SANDBOX_VARIABLES.sandboxProvider]: SandboxProvider.Container,
      [SANDBOX_VARIABLES.sandboxHosts]: '[]',
    },
  });

  await writeFile(
    join(packageDirectory, 'wrangler.jsonc'),
    `${JSON.stringify(configuration, undefined, JSON_INDENT_CHARS)}\n`,
  );
}

type BundleCommandInput = { readonly entry: string; readonly output: string };

async function bundleCommand({ entry, output }: BundleCommandInput) {
  return await build({
    absWorkingDir: CORE_FOLDER,
    entryPoints: [join(packageDirectory, entry)],
    outfile: join(outputDirectory, output),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: false,
    legalComments: 'linked',
    metafile: true,
    banner: { js: requireBanner },
    external: ['pg-native', 'cbor-extract'],
    logLevel: 'info',
  });
}

async function buildIdentity() {
  const execute = promisify(execFile);
  const { stdout } = await execute('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: CORE_FOLDER,
    encoding: 'utf8',
    timeout: SOURCE_TIMEOUT_MS,
  });

  const revision = stdout.trim();

  if (!GIT_OBJECT_ID_PATTERN.test(revision)) {
    throw new Error('Release revision must be a Git commit identity');
  }

  const toolConfiguration = await readFile(join(SOURCE_FOLDER, 'mise.toml'), 'utf8');
  const nodeVersion = /^node = "(\d+\.\d+\.\d+)"$/m.exec(toolConfiguration)?.[1];

  if (nodeVersion === undefined) {
    throw new Error('Release operations require one exact pinned Node version');
  }

  return { revision, nodeVersion };
}

async function bundleRuntime(revision: string): Promise<void> {
  await rm(outputDirectory, { recursive: true, force: true });
  await mkdir(outputDirectory, { recursive: true });

  const worker = await build({
    ...workerBuildOptions(),
    absWorkingDir: CORE_FOLDER,
    entryPoints: [join(packageDirectory, 'src/main.ts')],
    outfile: join(outputDirectory, 'worker.js'),
    bundle: true,
    format: 'esm',
    sourcemap: false,
    legalComments: 'linked',
    metafile: true,
    define: { 'import.meta.mechaneRevision': JSON.stringify(revision) },
    logLevel: 'info',
  });

  const workerOutput = Record.values(worker.metafile.outputs).find((output) => output.entryPoint !== undefined);

  if (workerOutput === undefined || !REQUIRED_EXPORTS.every((name) => workerOutput.exports.includes(name))) {
    throw new Error(
      'Worker must export its fetch handler, MechObject, AgentSlotObject, SessionObject, SandboxObject, MachineObject, and EgressGateway',
    );
  }

  const migration = await bundleCommand({ entry: 'src/migrate/main.ts', output: 'migrate.mjs' });
  const grant = await bundleCommand({ entry: 'src/grant/main.ts', output: 'grant.mjs' });
  const inputs = [worker, migration, grant].flatMap(({ metafile }) => Record.keys(metafile.inputs));

  await writeDependencyNotices({
    inputs,
    workingDirectory: CORE_FOLDER,
    outputPath: join(outputDirectory, 'THIRD_PARTY_LICENSES.txt'),
  });

  await cp(join(CORE_FOLDER, 'packages/browser/console/dist/client'), join(outputDirectory, 'console'), {
    recursive: true,
    dereference: true,
  });
}

async function main(): Promise<void> {
  const { revision, nodeVersion } = await buildIdentity();

  await bundleRuntime(revision);

  const execute = promisify(execFile);
  const migrationPath = join(outputDirectory, 'migrate.mjs');
  const nodeExecutable = distributionNodeExecutable();
  const descriptionPath = join(outputDirectory, '.postgres-migrations.json');

  await execute(nodeExecutable, [migrationPath], {
    timeout: SOURCE_TIMEOUT_MS,
    env: { MECHANE_MIGRATION_DESCRIPTION_PATH: descriptionPath },
  });

  const description = await readFile(descriptionPath, 'utf8');

  await rm(descriptionPath);

  const migrationJson = Schema.fromJsonString(PostgresMigrations);
  const postgresMigrations = Schema.decodeUnknownSync(migrationJson)(description);

  const metadata: RuntimeBuild = {
    version: RELEASE,
    revision,
    node_version: nodeVersion,
    postgres_migrations: postgresMigrations,
    worker_modules: [{ path: 'worker.js', content_type: MediaType.JavaScriptModule }],
  };

  await writeFile(join(outputDirectory, 'build.json'), `${JSON.stringify(metadata)}\n`);
  await writeWorkerConfiguration();
}

await main();
