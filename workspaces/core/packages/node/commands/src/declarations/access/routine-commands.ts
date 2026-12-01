import { RoutineInstructions, RoutineInterval, RoutineName } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId, renamedWireStruct, RoutineId, RoutineOccurrenceId } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const idArgument = { name: 'routine-id', summary: 'the routine UUID' } as const;
const RoutineSelection = renamedWireStruct({ fields: { routineId: RoutineId }, renames: { routineId: 'routine-id' } });
const OptionalAgentId = Schema.optionalKey(ManagedAgentId);
const OptionalRoutineId = Schema.optionalKey(RoutineId);
const OptionalOccurrenceId = Schema.optionalKey(RoutineOccurrenceId);
const IntervalFromArgument = Schema.NumberFromString.pipe(Schema.decodeTo(RoutineInterval));

export const ROUTINE_COMMANDS = {
  'routine list': {
    summary: 'list accessible routines in this workspace',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'listRoutines'],
    arguments: [],
    flags: {
      'agent-id': { kind: FlagKind.Text, summary: 'filter by managed agent' },
      'after-id': { kind: FlagKind.Text, summary: 'continue after this routine UUID' },
    },
    input: renamedWireStruct({
      fields: { agentId: OptionalAgentId, afterId: OptionalRoutineId },
      renames: { agentId: 'agent-id', afterId: 'after-id' },
    }),
  },
  'routine create': {
    summary: 'wake a managed session on a fixed minute interval',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'createRoutine'],
    arguments: [],
    flags: {
      'routine-id': { kind: FlagKind.Text, summary: 'stable UUID to reuse when retrying creation' },
      'session-id': { kind: FlagKind.Text, summary: 'live managed session ID' },
      'name': { kind: FlagKind.Text, summary: 'routine name' },
      'instructions': { kind: FlagKind.Text, summary: 'instructions with optional {{occurrence_id}} placeholder' },
      'interval-minutes': { kind: FlagKind.Text, summary: 'whole minutes between ticks' },
    },
    input: renamedWireStruct({
      fields: {
        routineId: OptionalRoutineId,
        sessionId: ManagedSessionId,
        name: RoutineName,
        instructions: RoutineInstructions,
        intervalMinutes: IntervalFromArgument,
      },
      renames: { routineId: 'routine-id', sessionId: 'session-id', intervalMinutes: 'interval-minutes' },
    }),
  },
  'routine show': {
    summary: 'show the routine in the selected workspace',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'showRoutine'],
    arguments: [idArgument],
    flags: {},
    input: RoutineSelection,
  },
  'routine pause': {
    summary: 'pause the routine in the selected workspace',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'pauseRoutine'],
    arguments: [idArgument],
    flags: {},
    input: RoutineSelection,
  },
  'routine resume': {
    summary: 'resume the routine in the selected workspace',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'resumeRoutine'],
    arguments: [idArgument],
    flags: {},
    input: RoutineSelection,
  },
  'routine run': {
    summary: 'queue a manual occurrence',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'runRoutine'],
    arguments: [idArgument],
    flags: { 'occurrence-id': { kind: FlagKind.Text, summary: 'stable UUID to reuse when retrying a manual wake' } },
    input: renamedWireStruct({
      fields: { routineId: RoutineId, occurrenceId: OptionalOccurrenceId },
      renames: { routineId: 'routine-id', occurrenceId: 'occurrence-id' },
    }),
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
