import { sha256Hex } from '@mechane/program';
import { readFile, writeFile } from 'node:fs/promises';
import { arch, platform } from 'node:os';
import { join } from 'node:path';
import { QUALIFICATION_FORMAT_VERSION, SOURCE_FOLDER } from '../constants.ts';
import { qualificationInputDigest } from '../qualification.ts';
import type { QualificationEvidence, QualificationRequest, QualifiedFile } from '../qualification.ts';
import type { FileDigest } from '../types.ts';
import type { CandidateChecks } from './candidate-checks.ts';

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
  const packages = await readFile(join(SOURCE_FOLDER, 'workspaces/core/bun.lock'));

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
      fixture_only: checked.coverage === 'full',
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

  const reports = acceptanceReports({ binding, checked, workerSha256 });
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

function acceptanceReports({
  binding,
  checked,
  workerSha256,
}: Pick<WriteEvidenceInput, 'checked' | 'workerSha256'> & {
  readonly binding: Omit<QualificationEvidence, 'name' | 'details'>;
}): ReadonlyArray<QualificationEvidence> {
  const hasGuestRecoveryProof =
    checked.coverage === 'full' &&
    GUEST_RECOVERY_GUARANTEES.every((guarantee) => checked.catalog.guarantees.includes(guarantee));

  return [
    {
      ...binding,
      name: 'complete',
      details:
        checked.coverage === 'package'
          ? { scope: 'complete artifact inventory and source identity' }
          : {
              command: ['mise', 'run', 'check:static'],
              infrastructure: 'infrastructure:verify',
              module_validation: 'tofu validate',
              configuration_tests: 'tofu test',
            },
    },
    {
      ...binding,
      // The v1 installer reads this report for both package inspection and local runtime evidence.
      name: 'artifact-scenarios',
      details: {
        scope: 'extracted Worker files, CLI manifests and OCI guest digests',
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
}
