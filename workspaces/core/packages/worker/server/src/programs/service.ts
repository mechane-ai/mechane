import type { ControlStore } from '@mechane/control-store';
import { ProgramInput, ProgramRunId, RequestConflict, RequestInvalid, TODOIST_PROGRAM_NAME } from '@mechane/protocol';
import type { ProgramOutput, ProgramRevision } from '@mechane/protocol';
import { Option, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { todoistTestValidator } from '../exo-imports/program-decisions.ts';
import { ProgramExecutionFailed } from './execution-failed.ts';
import { readProgram, saveProgram } from './git.ts';
import type { ProgramGit } from './git.ts';
import { runProgram } from './loader.ts';

export type ProgramBindings = { readonly git: ProgramGit | undefined; readonly loader: WorkerLoader | undefined };

type Records = ControlStore['managed']['programs'];
type Services = ProgramBindings & { readonly records: Records };
type Target = Parameters<Records['show']>[0];
type Inspect = Target & { readonly revision?: string };
type Draft = Target & { readonly source: string; readonly parentRevision: string | null };
type Test = Target & { readonly revision: string; readonly input: ProgramInput };
type Invocation = Parameters<Records['pin']>[0] & {
  readonly input: unknown;
  readonly batchId: string;
  readonly validateOutput: (output: unknown) => boolean;
};
type ReadSourceInput = Pick<ProgramBindings, 'git'> & { readonly target: Target; readonly revision: ProgramRevision };
type SaveDraftInput = { readonly services: Services; readonly draft: Draft };
type InspectProgramInput = { readonly services: Services; readonly selection: Inspect };
type TestRevisionInput = { readonly services: Services; readonly test: Test };
type InvokeProgramInput = { readonly services: Services; readonly invocation: Invocation };
type ValidatedResultInput = {
  readonly receipt: Awaited<ReturnType<Records['finish']>>;
  readonly validateOutput: Invocation['validateOutput'];
};
type ExecuteInput = {
  readonly services: ProgramBindings;
  readonly target: Target;
  readonly revision: ProgramRevision;
  readonly input: ProgramInput;
  readonly validateOutput: Invocation['validateOutput'];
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

async function execute({ services: { git, loader }, target, revision, input, validateOutput }: ExecuteInput) {
  try {
    const source = await readSource({ git, target, revision });
    const output = await runProgram({ loader, source, input });

    if (!validateOutput(output)) throw new ProgramExecutionFailed({});

    return { output, error: null };
  } catch {
    // Only a fixed failure code may cross the execution boundary or survive in receipts.
    return { output: null, error: 'execution_failed' } as const;
  }
}

function testValidator({ name, input }: Pick<Test, 'name' | 'input'>): Invocation['validateOutput'] {
  if (name !== TODOIST_PROGRAM_NAME) return () => true;

  const validate = todoistTestValidator(input);

  if (validate === null) {
    throw new RequestInvalid({ reason: 'Test todoist-sync with a batch of synthetic Todoist changes.' });
  }

  return validate;
}

async function testRevision({ services, test: { input, ...target } }: TestRevisionInput) {
  const { records } = services;
  const revision = await records.revision(target);
  const validateOutput = testValidator({ name: target.name, input });
  const attempt = {
    ...target,
    runId: ProgramRunId.make(crypto.randomUUID()),
    batchId: null,
    mode: 'test',
    inputDigest: digest(JSON.stringify(input)),
  } as const;

  await records.begin(attempt);

  const result = await execute({ services, target, revision, input, validateOutput });
  const receipt = await records.finish({ ...attempt, error: result.error, output: null });

  return { ...receipt, output: result.output };
}

async function invokeProgram({
  services,
  invocation: { input: rawInput, batchId, validateOutput, ...target },
}: InvokeProgramInput): Promise<ProgramOutput> {
  const { records } = services;
  const revision = await records.pin(target);

  if (revision === null) return null;
  if (!Schema.is(ProgramInput)(rawInput)) throw new RequestInvalid({ reason: 'Invalid program input' });

  const inputDigest = digest(JSON.stringify(rawInput));
  const attempt = { ...target, mode: 'live', revision: revision.revision, batchId, inputDigest } as const;
  const previous = await records.begin(attempt);

  if (Option.isSome(previous.finishedAt)) {
    return validatedResult({ receipt: previous, validateOutput });
  }

  const result = await execute({ services, target, revision, input: rawInput, validateOutput });
  const receipt = await records.finish({ ...attempt, ...result });

  return validatedResult({ receipt, validateOutput });
}

function validatedResult({ receipt, validateOutput }: ValidatedResultInput): ProgramOutput {
  if (Option.isSome(receipt.error) || receipt.output === null || !validateOutput(receipt.output)) {
    throw new ProgramExecutionFailed({});
  }

  return receipt.output;
}

export function createProgramService(services: Services) {
  const { records } = services;

  return {
    list: records.list,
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
