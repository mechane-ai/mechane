import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import type { Routine } from '@mechane/protocol';
import { RoutineId, RoutineOccurrenceId } from '@mechane/records';
import { Effect, Option } from 'effect';
import { documentRun } from '../document-run.ts';
import { withWorkspace } from '../with-workspace.ts';

type RoutineView = { readonly routine: Routine };

function describeRoutine({ routine }: RoutineView): string {
  let cadence = `every ${routine.intervalMinutes} min`;

  if (routine.isPaused) {
    cadence = 'paused';
  }

  return [routine.routineId, routine.name, cadence, routine.sessionId].join('  ');
}

type RoutineDocument = { readonly result: Routine; readonly lines: ReadonlyArray<string> };

function routineResult({ routine }: RoutineView): RoutineDocument {
  const lines = [describeRoutine({ routine })];
  const lastOccurrence = routine.lastOccurrenceId;

  if (Option.isSome(lastOccurrence)) {
    lines.push(lastOccurrence.value);
  }

  return { result: routine, lines };
}

const listRoutines = Effect.fn('listRoutines')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'routine list'>): Effect.fn.Return<CommandResult<'routine list'>, RunFailure> {
  const result = yield* withWorkspace({
    call,
    origin,
    credentials,
    selectedWorkspaceId,
    use: ({ token, workspaceId }) =>
      call({ name: 'listRoutines', credential: token, input: { ...input, workspaceId } }),
  });

  return { result, lines: result.items.map((routine) => describeRoutine({ routine })) };
});

const createRoutine = Effect.fn('createRoutine')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'routine create'>): Effect.fn.Return<CommandResult<'routine create'>, RunFailure> {
  const requested = Option.fromUndefinedOr(input.routineId);
  const routineId = Option.getOrElse(requested, () => RoutineId.make(crypto.randomUUID()));

  writeDiagnostic({
    program: PROGRAM,
    line: `Retry this request with --routine-id ${routineId} and the same arguments`,
  });

  const result = yield* withWorkspace({
    call,
    origin,
    credentials,
    selectedWorkspaceId,
    use: ({ token, workspaceId }) =>
      call({ name: 'createRoutine', credential: token, input: { ...input, workspaceId, routineId } }),
  });

  return routineResult({ routine: result });
});

const showRoutine = Effect.fn('showRoutine')(function* ({
  input,
  ...workspace
}: RunInput<'routine show'>): Effect.fn.Return<CommandResult<'routine show'>, RunFailure> {
  const routine = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'showRoutine', credential: token, input: { ...input, workspaceId } }),
  });

  return routineResult({ routine });
});

const pauseRoutine = Effect.fn('pauseRoutine')(function* ({
  input,
  ...workspace
}: RunInput<'routine pause'>): Effect.fn.Return<CommandResult<'routine pause'>, RunFailure> {
  const routine = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'pauseRoutine', credential: token, input: { ...input, workspaceId } }),
  });

  return routineResult({ routine });
});

const resumeRoutine = Effect.fn('resumeRoutine')(function* ({
  input,
  ...workspace
}: RunInput<'routine resume'>): Effect.fn.Return<CommandResult<'routine resume'>, RunFailure> {
  const routine = yield* withWorkspace({
    ...workspace,
    use: ({ token, workspaceId }) =>
      workspace.call({ name: 'resumeRoutine', credential: token, input: { ...input, workspaceId } }),
  });

  return routineResult({ routine });
});

const runRoutine = Effect.fn('runRoutine')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'routine run'>): Effect.fn.Return<CommandResult<'routine run'>, RunFailure> {
  const requested = Option.fromUndefinedOr(input.occurrenceId);
  const occurrenceId = Option.getOrElse(requested, () => RoutineOccurrenceId.make(crypto.randomUUID()));

  writeDiagnostic({
    program: PROGRAM,
    line: `Retry this request with --occurrence-id ${occurrenceId} and the same arguments`,
  });

  const result = yield* withWorkspace({
    call,
    origin,
    credentials,
    selectedWorkspaceId,
    use: ({ token, workspaceId }) =>
      call({ name: 'runRoutine', credential: token, input: { ...input, workspaceId, occurrenceId } }),
  });

  return routineResult({ routine: result });
});

export const ROUTINE_RUNS = {
  'routine list': documentRun({ run: listRoutines }),
  'routine create': documentRun({ run: createRoutine }),
  'routine show': documentRun({ run: showRoutine }),
  'routine pause': documentRun({ run: pauseRoutine }),
  'routine resume': documentRun({ run: resumeRoutine }),
  'routine run': documentRun({ run: runRoutine }),
} as const;
