import { ManagedAgentId, ManagedSessionId, RecordId, RecordText, wireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import { WireTime } from '../../schemas.ts';

const maxRoutineNameChars = 120;
const maxRoutineInstructionChars = 32_000;
const RecordedIntervalMinutes = Schema.Int;
export const RoutineRecordId = RecordId.pipe(Schema.brand('RoutineId'));
export const OccurrenceRecordId = RecordId.pipe(Schema.brand('RoutineOccurrenceId'));

/** Display name for a new routine. */
export const RoutineName = Schema.String.check(Schema.isBetweenLength(1, maxRoutineNameChars));

export type RoutineName = typeof RoutineName.Type;
/** Instructions delivered to the managed session at each occurrence. */
export const RoutineInstructions = Schema.String.check(Schema.isBetweenLength(1, maxRoutineInstructionChars));

export type RoutineInstructions = typeof RoutineInstructions.Type;
/** Cadence for a new routine, in whole minutes. */
export const RoutineInterval = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 525_600 }));

export type RoutineInterval = typeof RoutineInterval.Type;

/** A scheduled instruction bound to one managed session in its workspace. */
export const Routine = wireStruct({
  fields: {
    routineId: RoutineRecordId,
    workspaceId: WorkspaceId,
    sessionId: ManagedSessionId,
    agentId: ManagedAgentId,
    name: RecordText,
    instructions: RecordText,
    intervalMinutes: RecordedIntervalMinutes,
    isPaused: Schema.Boolean,
    /** Absent while the routine is paused. */
    nextDueAt: Schema.OptionFromNullOr(WireTime),
    /** Absent until the first scheduled or manual occurrence. */
    lastOccurrenceId: Schema.OptionFromNullOr(OccurrenceRecordId),
    /** Absent until an occurrence reaches the managed session. */
    lastDeliveredAt: Schema.OptionFromNullOr(WireTime),
  },
});

export type Routine = typeof Routine.Type;

/** One page of routines the caller can access in the workspace. */
export const RoutineList = wireStruct({
  fields: {
    items: Schema.Array(Routine),
    /** Absent on the final page. */
    nextCursor: Schema.OptionFromNullOr(RoutineRecordId),
  },
});
