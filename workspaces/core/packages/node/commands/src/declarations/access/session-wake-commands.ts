import { ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedSessionId, renamedWireStruct, RoutineId } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const GrantDaysFromArgument = Schema.NumberFromString.pipe(Schema.decodeTo(ExoWakeGrantDays));
const OptionalCommandFile = Schema.optionalKey(Schema.NonEmptyString);
const OptionalRenewal = Schema.optionalKey(RoutineId);
const OptionalGrantDays = Schema.optionalKey(GrantDaysFromArgument);

export const SESSION_WAKE_COMMANDS = {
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
      'target-file': { kind: FlagKind.Text, summary: 'new private file for exo work create --wake-target @file' },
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
