import { ManagedSessionId, renamedWireStruct } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

export const SESSION_WAKE_COMMANDS = {
  'session wake-authorize': {
    summary: 'approve an exo wake credential for this managed session and save it to a new private file',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'requestExoWake', 'getExoWakeRequest'],
    arguments: [{ name: 'session-id', summary: 'the managed session to wake' }],
    flags: {
      'target-file': { kind: FlagKind.Text, summary: 'new private file for exo work create --wake-target @file' },
    },
    input: renamedWireStruct({
      fields: { sessionId: ManagedSessionId, targetFile: Schema.NonEmptyString },
      renames: { sessionId: 'session-id', targetFile: 'target-file' },
    }),
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
