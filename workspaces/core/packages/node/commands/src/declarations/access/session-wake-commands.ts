import { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedSessionId, renamedWireStruct, RoutineId } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const GrantDaysFromArgument = Schema.NumberFromString.pipe(Schema.decodeTo(ExoWakeGrantDays));
const OptionalCommandFile = Schema.optionalKey(Schema.NonEmptyString);
const OptionalRenewal = Schema.optionalKey(RoutineId);
const OptionalGrantDays = Schema.optionalKey(GrantDaysFromArgument);

const sealedAccess = {
  shape: CommandShape.Document,
  operations: ['listWorkspaces', 'configureExoRuns'],
  arguments: [{ name: 'session-id', summary: 'the session you authorized exo to wake' }],
  flags: { grant: { kind: FlagKind.Text, summary: 'your message wake grant UUID for this session' } },
  input: renamedWireStruct({
    fields: { sessionId: ManagedSessionId, grantId: RoutineId },
    renames: { sessionId: 'session-id', grantId: 'grant' },
  }),
} as const;

export const SESSION_WAKE_COMMANDS = {
  'session sealed-grant': {
    ...sealedAccess,
    summary:
      'allow exo to start paid sealed model sessions in your personal workspace until this grant expires or rotates',
  },
  'session sealed-revoke': { ...sealedAccess, summary: 'block sealed model runs and keep the wake credential active' },
  'session wake-authorize': {
    summary: 'approve an exo wake credential for this managed session and save it to a new private file',
    shape: CommandShape.Document,
    operations: [
      'listWorkspaces',
      'requestExoWake',
      'getExoWakeRequest',
      'inspectExoWake',
      'installManagedWakeCommand',
    ],
    arguments: [{ name: 'session-id', summary: 'the managed session to wake' }],
    flags: {
      'direct-command-file': {
        kind: FlagKind.Text,
        summary: 'install a reviewed JSON command on a fresh grant and pin its digest in the target',
      },
      'grant-days': { kind: FlagKind.Text, summary: 'wake grant duration in days, 90 (default) or 1095' },
      'renew-grant': {
        kind: FlagKind.Text,
        summary: 'rotate this grant ID after approval, preserving pending work and invalidating the old credential',
      },
      'target-file': { kind: FlagKind.Text, summary: 'new private file for the exo wake credential' },
    },
    input: renamedWireStruct({
      fields: {
        sessionId: ManagedSessionId,
        targetFile: Schema.NonEmptyString,
        directCommandFile: OptionalCommandFile,
        grantDays: OptionalGrantDays,
        renewGrantId: OptionalRenewal,
      },
      renames: {
        sessionId: 'session-id',
        targetFile: 'target-file',
        directCommandFile: 'direct-command-file',
        grantDays: 'grant-days',
        renewGrantId: 'renew-grant',
      },
    }),
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
