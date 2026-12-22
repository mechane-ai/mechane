import { RunOutcome } from '@mechane/cli-kernel';
import type { CommandResult, CommandRunInput, RunFailure, RunInput } from '@mechane/cli-kernel';
import {
  PROGRAM_INPUT_MAX_BYTES,
  PROGRAM_OUTPUT_MAX_BYTES,
  PROGRAM_SOURCE_MAX_BYTES,
  ProgramInput,
  ProgramOutput,
  ProgramSource,
} from '@mechane/protocol';
import type { Program, ProgramRevision, ProgramRun } from '@mechane/protocol';
import { Effect, Option, Schema } from 'effect';
import { stripVTControlCharacters } from 'node:util';
import { documentRun } from '../document-run.ts';
import { withWorkspace } from '../with-workspace.ts';
import { PROGRAM_ACCESS_RUNS } from './program-access.ts';
import { readProgramFile } from './read-program-file.ts';

const inputJson = Schema.fromJsonString(ProgramInput);
const outputJson = Schema.fromJsonString(ProgramOutput);

function describeProgram({ name, headRevision, activeRevision }: Program): string {
  const active = Option.getOrElse(activeRevision, () => 'disabled');

  return `${name}  head ${headRevision}  active ${active}`;
}

function describeRevision({ revision, createdAt, tested }: ProgramRevision): string {
  if (tested) {
    return `${revision}  ${createdAt}  tested`;
  }

  return `${revision}  ${createdAt}  untested`;
}

function describeRun({ startedAt, mode, revision, runId, error, finishedAt }: ProgramRun): string {
  const receipt = `${startedAt}  ${mode}  ${revision}  ${runId}`;

  if (Option.isSome(error)) {
    return `${receipt}  ${error.value}`;
  }

  if (Option.isNone(finishedAt)) {
    return `${receipt}  pending`;
  }

  return `${receipt}  completed`;
}

const listPrograms = Effect.fn('listPrograms')(function* ({
  input,
  ...workspace
}: RunInput<'program list'>): Effect.fn.Return<CommandResult<'program list'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'listPrograms', credential: token, input: { ...input, workspaceId } }),
  });

  return { result, lines: result.programs.map(describeProgram) };
});

const showProgram = Effect.fn('showProgram')(function* ({
  input,
  ...workspace
}: RunInput<'program show'>): Effect.fn.Return<CommandResult<'program show'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'showProgram', credential: token, input: { ...input, workspaceId } }),
  });

  const lines = [
    describeProgram(result.program),
    'Recent revisions',
    ...result.history.map(describeRevision),
    `Source ${result.revision.revision}  SHA-256 ${result.revision.digest}`,
    stripVTControlCharacters(result.source),
  ];

  return { result, lines };
});

const saveProgram = Effect.fn('saveProgram')(function* ({
  input,
  ...workspace
}: RunInput<'program save'>): Effect.fn.Return<CommandResult<'program save'>, RunFailure> {
  const { agentId, name, sourceFile } = input;
  const parentRevision = Option.fromUndefinedOr(input.parentRevision);
  const source = yield* readProgramFile({
    file: sourceFile,
    maxBytes: PROGRAM_SOURCE_MAX_BYTES,
    schema: ProgramSource,
    format: 'JavaScript',
  });

  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({
        name: 'saveProgram',
        credential: token,
        input: { workspaceId, agentId, name, source, parentRevision },
      }),
  });

  return { result, lines: [describeProgram(result)] };
});

const testProgram = Effect.fn('testProgram')(function* ({
  input,
  write,
  ...workspace
}: CommandRunInput<'program test'>): Effect.fn.Return<RunOutcome, RunFailure> {
  const { inputFile, expectedFile, ...target } = input;

  const sample = yield* readProgramFile({
    file: inputFile,
    maxBytes: PROGRAM_INPUT_MAX_BYTES,
    schema: inputJson,
    format: 'input JSON',
  });

  const expectedOutput = yield* readProgramFile({
    file: expectedFile,
    maxBytes: PROGRAM_OUTPUT_MAX_BYTES,
    schema: outputJson,
    format: 'expected output JSON',
  });

  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({
        name: 'testProgram',
        credential: token,
        input: { ...target, workspaceId, input: sample, expectedOutput },
      }),
  });

  const lines = [describeRun(result), JSON.stringify(result.output)];

  write({ result: { result, lines } });

  if (Option.isSome(result.error) || Option.isNone(result.finishedAt)) {
    return RunOutcome.Incomplete;
  }

  return RunOutcome.Completed;
});

const activateProgram = Effect.fn('activateProgram')(function* ({
  input,
  ...workspace
}: RunInput<'program activate'>): Effect.fn.Return<CommandResult<'program activate'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'activateProgram', credential: token, input: { ...input, workspaceId } }),
  });

  return { result, lines: [describeProgram(result)] };
});

const disableProgram = Effect.fn('disableProgram')(function* ({
  input,
  ...workspace
}: RunInput<'program disable'>): Effect.fn.Return<CommandResult<'program disable'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'disableProgram', credential: token, input: { ...input, workspaceId } }),
  });

  return { result, lines: [describeProgram(result)] };
});

const listProgramRuns = Effect.fn('listProgramRuns')(function* ({
  input,
  ...workspace
}: RunInput<'program runs'>): Effect.fn.Return<CommandResult<'program runs'>, RunFailure> {
  const result = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'listProgramRuns', credential: token, input: { ...input, workspaceId } }),
  });

  return { result, lines: ['Recent runs', ...result.runs.map(describeRun)] };
});

export const PROGRAM_RUNS = {
  ...PROGRAM_ACCESS_RUNS,
  'program list': documentRun({ run: listPrograms }),
  'program show': documentRun({ run: showProgram }),
  'program save': documentRun({ run: saveProgram }),
  'program test': testProgram,
  'program activate': documentRun({ run: activateProgram }),
  'program disable': documentRun({ run: disableProgram }),
  'program runs': documentRun({ run: listProgramRuns }),
} as const;
