import type { ControlStore } from '@mechane/control-store';
import { ProgramRunId, RequestConflict, RequestInvalid } from '@mechane/protocol';
import type { OperationInput, ProgramInput, ProgramRevision, ProgramRun, catalog } from '@mechane/protocol';
import { Option } from 'effect';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readProgram, saveProgram } from './git.ts';
import type { ProgramGit } from './git.ts';
import { runProgram } from './loader.ts';

export type ProgramBindings = { readonly git: ProgramGit | undefined; readonly loader: WorkerLoader | undefined };

type Records = ControlStore['managed']['programs'];
type Services = ProgramBindings & { readonly records: Records };
type Target = Parameters<Records['show']>[0];
type Inspect = Target & { readonly revision?: string };
type Draft = Target & { readonly source: string; readonly parentRevision: string | null };
type Test = Target & typeof catalog.testProgram.body.Type;
type Invocation = OperationInput<typeof catalog.invokeExoProgram> & { readonly tokenHash: string };
type ReadSourceInput = Pick<ProgramBindings, 'git'> & { readonly target: Target; readonly revision: ProgramRevision };
type SaveDraftInput = { readonly services: Services; readonly draft: Draft };
type InspectProgramInput = { readonly services: Services; readonly selection: Inspect };
type TestRevisionInput = { readonly services: Services; readonly test: Test };
type InvokeProgramInput = { readonly services: Services; readonly invocation: Invocation };
type ExecuteInput = {
  readonly services: ProgramBindings;
  readonly target: Target;
  readonly revision: ProgramRevision;
  readonly input: ProgramInput;
};

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function readSource({ git, target: { workspaceId, agentId, name }, revision }: ReadSourceInput) {
  return readProgram({ git, workspaceId, agentId, name, commitId: revision.revision, digest: revision.digest });
}

async function saveDraft({ services: { records, git }, draft: { source, parentRevision, ...target } }: SaveDraftInput) {
  const program = await records.prepare(target);

  if ((program?.headRevision ?? null) !== parentRevision) {
    if (program !== null) {
      const head = await records.revision({ ...target, revision: program.headRevision });

      if (Option.getOrNull(head.parentRevision) === parentRevision && head.digest === digest(source)) {
        return program;
      }
    }

    throw new RequestConflict({ reason: 'The program has changed. Reload its latest revision before saving.' });
  }

  const { workspaceId, agentId, name } = target;
  const commit = await saveProgram({ git, workspaceId, agentId, name, source, parentCommitId: parentRevision });

  return await records.save({ ...target, parentRevision, revision: commit.commitId, digest: commit.digest });
}

async function inspectProgram({
  services: { records, git },
  selection: { revision: selected, ...target },
}: InspectProgramInput) {
  const program = await records.show(target);
  const revision = await records.revision({ ...target, revision: selected ?? program.headRevision });
  const source = await readSource({ git, target, revision });
  const history = await records.revisions(target);

  return { program, revision, source, history };
}

async function execute({ services: { git, loader }, target, revision, input }: ExecuteInput) {
  const source = await readSource({ git, target, revision });

  return await runProgram({ loader, source, input });
}

async function testRevision({ services, test: { input, expectedOutput, ...target } }: TestRevisionInput) {
  const { records } = services;
  const revision = await records.revision(target);
  const attempt = {
    ...target,
    runId: ProgramRunId.make(crypto.randomUUID()),
    expectedDigest: digest(JSON.stringify(expectedOutput)),
    mode: 'test',
    inputDigest: digest(JSON.stringify(input)),
  } as const;

  await records.begin(attempt);

  const { output, error } = await execute({ services, target, revision, input });

  const testError: 'execution_failed' | null = (() => {
    if (!isDeepStrictEqual(output, expectedOutput)) return 'execution_failed';

    return error;
  })();

  const receipt = await records.finish({ ...attempt, error: testError, output: null });

  return { ...receipt, output };
}

function completedResult({ runId, revision, output, error }: ProgramRun) {
  if (Option.isSome(error)) throw new RequestInvalid({ reason: 'The program failed to produce a result.' });

  return { runId, revision, output };
}

async function invokeProgram({ services, invocation: { input, ...request } }: InvokeProgramInput) {
  const { records } = services;
  const pin = { ...request, inputDigest: digest(JSON.stringify(input)) };
  const { agentId, principalId, revision, receipt } = await records.pin(pin);

  if (Option.isSome(receipt.finishedAt)) return completedResult(receipt);

  const target = { ...pin, agentId, principalId };
  const result = await execute({ services, target, revision, input });
  // Concurrent retries can race. Only the store's winning receipt is authoritative.
  const completed = await records.finish({ ...target, mode: 'live', revision: revision.revision, ...result });

  return completedResult(completed);
}

export function createProgramService(services: Services) {
  const { records } = services;

  return {
    list: records.list,
    access: records.access,
    configureExecution: records.configureExecution,
    configureAuthor: records.configureAuthor,
    show: async (target: Inspect) => await inspectProgram({ services, selection: target }),
    save: async (draft: Draft) => await saveDraft({ services, draft }),
    test: async (test: Test) => await testRevision({ services, test }),
    activate: records.activate,
    disable: records.disable,
    runs: records.runs,
    invoke: async (invocation: Invocation) => await invokeProgram({ services, invocation }),
  };
}

export type ProgramService = ReturnType<typeof createProgramService>;
