import { sha256Hex } from '@mechane/program';
import { readFile, writeFile } from 'node:fs/promises';
import { arch, platform } from 'node:os';
import { join } from 'node:path';
import { QUALIFICATION_FORMAT_VERSION, SOURCE_FOLDER } from '../constants.ts';
import { qualificationInputDigest } from '../qualification.ts';
import type { QualificationEvidence, QualificationRequest, QualifiedFile } from '../qualification.ts';
import type { FileDigest } from '../types.ts';
import type { CandidateChecks } from './shard-schema.ts';

const GUEST_RECOVERY_GUARANTEES: ReadonlyArray<string> = [
  'an installed session recovers a single confirmed command result after acknowledgement loss, restart, and guest loss',
  'acknowledged files and recovery receipts survive the hard loss of a busy installed guest',
];

type WriteEvidenceInput = {
  readonly folder: string;
  readonly source: string;
  readonly tree: string;
  readonly artifacts: FileDigest;
  readonly installation: FileDigest;
  readonly workerSha256: string;
  readonly checked: CandidateChecks;
};

/** Creates reports only from completed canonical checks, never from operator-written success declarations. */
export async function writeAcceptanceEvidence({
  folder,
  source,
  tree,
  artifacts,
  installation,
  workerSha256,
  checked,
}: WriteEvidenceInput): Promise<QualificationRequest> {
  const inputs: Record<keyof QualificationRequest['inputs'], Array<QualifiedFile>> = {
    toolchain: [],
    fixtures: [],
    policy: [],
    configuration: [],
  };

  async function put(path: string, value: unknown): Promise<QualifiedFile> {
    const text = `${JSON.stringify(value)}\n`;

    await writeFile(join(folder, path), text, { flag: 'wx' });

    return { path, sha256: sha256Hex({ contents: text }), bytes: Buffer.byteLength(text) };
  }

  const lock = await readFile(join(SOURCE_FOLDER, 'mise.lock'));
  const packages = await readFile(join(SOURCE_FOLDER, 'workspaces/core/pnpm-lock.yaml'));

  inputs.toolchain.push(
    await put('qualification-toolchain.json', {
      node_version: process.versions.node,
      platform: platform(),
      architecture: arch(),
      mise_lock_sha256: sha256Hex({ contents: lock }),
      package_lock_sha256: sha256Hex({ contents: packages }),
      tools: checked.tools,
    }),
  );
  inputs.fixtures.push(
    await put('qualification-fixtures.json', {
      fixture_only: true,
      public_commit: source,
      coverage: checked.coverage,
      catalog: checked.catalog,
    }),
  );
  inputs.policy.push(await put('qualification-source.json', { public_commit: source, source_tree: tree.trim() }));
  inputs.configuration.push(
    await put('qualification-configuration.json', {
      artifact_mode: true,
      source_watch: false,
      worker_sha256: workerSha256,
      guest_manifest: checked.guestImage,
      cli: checked.cli,
    }),
  );

  const logs = checked.logs.filter((log) => log.contents.length > 0);

  for (const log of logs) {
    await writeFile(join(folder, log.name), log.contents, { flag: 'wx' });
    inputs.policy.push({
      path: log.name,
      sha256: sha256Hex({ contents: log.contents }),
      bytes: Buffer.byteLength(log.contents),
    });
  }

  const binding = {
    format_version: QUALIFICATION_FORMAT_VERSION,
    outcome: 'passed',
    public_commit: source,
    artifacts: { path: 'artifacts.json', ...artifacts },
    installation: { path: 'installation.json', ...installation },
    inputs_sha256: qualificationInputDigest({ inputs }),
  } as const;

  const hasGuestRecoveryProof = GUEST_RECOVERY_GUARANTEES.every((guarantee) =>
    checked.catalog.guarantees.includes(guarantee),
  );

  const reports: ReadonlyArray<QualificationEvidence> = [
    {
      ...binding,
      name: 'complete',
      details: {
        command: ['mise', 'run', 'check:static'],
        infrastructure: checked.publishedProvider ?? 'infrastructure:verify',
        module_validation: 'tofu validate',
        configuration_tests: 'tofu test',
      },
    },
    {
      ...binding,
      name: 'artifact-scenarios',
      details: {
        coverage: checked.coverage,
        catalog: checked.catalog,
        worker_sha256: workerSha256,
        guest_manifest: checked.guestImage,
        ...(hasGuestRecoveryProof && { guest_recovery: 'durable-tool-recovery-v1' }),
        cli: checked.cli,
      },
    },
    {
      ...binding,
      name: 'shipped-formats',
      details: { scope: 'current installation inventory and migration integrity' },
    },
  ];

  const checks: Array<QualificationRequest['checks'][number]> = [];

  for (const report of reports) {
    checks.push({
      name: report.name,
      outcome: 'passed',
      evidence: await put(`qualification-${report.name}.json`, report),
    });
  }

  return { inputs, checks };
}
