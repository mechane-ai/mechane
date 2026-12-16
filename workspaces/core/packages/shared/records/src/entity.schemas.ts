import { Schema } from 'effect';
import { MANAGED_SESSION_ID_PATTERN } from './constants.ts';
import { RandomId, RecordId } from './schemas.ts';

/** The ID of a mech within its workspace. */
export const MechId = RecordId.pipe(Schema.brand('MechId'));
export type MechId = typeof MechId.Type;

const managedAgentPattern = Schema.isPattern(/^agent_[A-Za-z0-9_-]{1,128}$/u);
export const ManagedAgentId = Schema.String.check(managedAgentPattern).pipe(Schema.brand('ManagedAgentId'));
export type ManagedAgentId = typeof ManagedAgentId.Type;

const managedSessionPattern = Schema.isPattern(MANAGED_SESSION_ID_PATTERN);
export const ManagedSessionId = Schema.String.check(managedSessionPattern).pipe(Schema.brand('ManagedSessionId'));
export type ManagedSessionId = typeof ManagedSessionId.Type;

const managedThreadPattern = Schema.isPattern(/^sthr_[A-Za-z0-9_-]{1,128}$/u);
export const ManagedThreadId = Schema.String.check(managedThreadPattern).pipe(Schema.brand('ManagedThreadId'));
export type ManagedThreadId = typeof ManagedThreadId.Type;

export const RoutineId = RandomId.pipe(Schema.brand('RoutineId'));
export type RoutineId = typeof RoutineId.Type;
export const RoutineOccurrenceId = RandomId.pipe(Schema.brand('RoutineOccurrenceId'));
export type RoutineOccurrenceId = typeof RoutineOccurrenceId.Type;

export const MachineId = RecordId.pipe(Schema.brand('MachineId'));
export type MachineId = typeof MachineId.Type;

export const NativeSnapshotId = RecordId.pipe(Schema.brand('NativeSnapshotId'));
export type NativeSnapshotId = typeof NativeSnapshotId.Type;

/** The ID of the workspace that owns its resources and grants. */
export const WorkspaceId = RecordId.pipe(Schema.brand('WorkspaceId'));
export type WorkspaceId = typeof WorkspaceId.Type;

/** The ID of the authenticated actor recorded on an operation. */
export const PrincipalId = RecordId.pipe(Schema.brand('PrincipalId'));
export type PrincipalId = typeof PrincipalId.Type;

/** A credential of one service principal in one workspace. */
export const ServiceKeyId = RecordId.pipe(Schema.brand('ServiceKeyId'));
export type ServiceKeyId = typeof ServiceKeyId.Type;

export const SessionId = RecordId.pipe(Schema.brand('SessionId'));
export type SessionId = typeof SessionId.Type;

/** The ID of an API key belonging to a principal. */
export const KeyId = RecordId.pipe(Schema.brand('KeyId'));
export type KeyId = typeof KeyId.Type;

/** The ID of a notification record. */
export const NotificationId = RecordId.pipe(Schema.brand('NotificationId'));
export type NotificationId = typeof NotificationId.Type;
