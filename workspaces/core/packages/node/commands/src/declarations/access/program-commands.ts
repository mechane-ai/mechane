import { ProgramName, ProgramRevisionId } from '@mechane/protocol';
import { ManagedAgentId, renamedWireStruct } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const agent = { name: 'agent-id', summary: 'the managed agent ID' } as const;
const name = { name: 'name', summary: 'the program name, using lowercase letters, digits and hyphens' } as const;
const revision = { kind: FlagKind.Text, summary: 'the full Git commit ID' } as const;
const fields = { agentId: ManagedAgentId, name: ProgramName } as const;
const renames = { agentId: 'agent-id' } as const;
const optionalRevision = Schema.optionalKey(ProgramRevisionId);
const target = {
  shape: CommandShape.Document,
  arguments: [agent, name],
  flags: {},
  input: renamedWireStruct({ fields, renames }),
} as const;

export const PROGRAM_COMMANDS = {
  'program list': {
    ...target,
    summary: 'list programs and their active revisions for an agent',
    operations: ['listWorkspaces', 'listPrograms'],
    arguments: [agent],
    input: renamedWireStruct({ fields: { agentId: ManagedAgentId }, renames }),
  },
  'program show': {
    ...target,
    summary: 'inspect source and recent revision history, defaulting to the latest commit',
    operations: ['listWorkspaces', 'showProgram'],
    flags: { revision },
    input: renamedWireStruct({ fields: { ...fields, revision: optionalRevision }, renames }),
  },
  'program save': {
    ...target,
    summary: 'commit JavaScript source without changing the active revision',
    operations: ['listWorkspaces', 'saveProgram'],
    flags: {
      source: { kind: FlagKind.Text, summary: 'path to a UTF-8 JavaScript file' },
      parent: { kind: FlagKind.Text, summary: 'current head commit ID, required when updating a program' },
    },
    input: renamedWireStruct({
      fields: { ...fields, sourceFile: Schema.NonEmptyString, parentRevision: optionalRevision },
      renames: { ...renames, sourceFile: 'source', parentRevision: 'parent' },
    }),
  },
  'program test': {
    ...target,
    summary: 'test a saved revision with local JSON input',
    operations: ['listWorkspaces', 'testProgram'],
    flags: { revision, input: { kind: FlagKind.Text, summary: 'path to a UTF-8 JSON file' } },
    input: renamedWireStruct({
      fields: { ...fields, revision: ProgramRevisionId, inputFile: Schema.NonEmptyString },
      renames: { ...renames, inputFile: 'input' },
    }),
  },
  'program activate': {
    ...target,
    summary: 'activate a tested revision or roll back to an earlier tested commit',
    operations: ['listWorkspaces', 'activateProgram'],
    flags: { revision },
    input: renamedWireStruct({ fields: { ...fields, revision: ProgramRevisionId }, renames }),
  },
  'program disable': {
    ...target,
    summary: 'disable future runs and retain the program history',
    operations: ['listWorkspaces', 'disableProgram'],
  },
  'program runs': {
    ...target,
    summary: 'inspect recent run receipts without exposing inputs or outputs',
    operations: ['listWorkspaces', 'listProgramRuns'],
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
