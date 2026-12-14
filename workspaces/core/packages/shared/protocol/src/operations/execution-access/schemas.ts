import {
  boundedText,
  Bytes,
  BYTES_PER_KIBIBYTE,
  EXECUTION_VARIABLE_NAME_PATTERN,
  ManagedSessionId,
  RecordText,
  wireStruct,
} from '@mechane/records';
import { Record, Schema } from 'effect';
import { IntegrationSecretReference } from '../credentials/schemas.ts';

const VARIABLE_MAX_BYTES = 4 * BYTES_PER_KIBIBYTE;
const RESTRICTED_SCRIPT_MAX_BYTES = 16 * BYTES_PER_KIBIBYTE;

const RESERVED_VARIABLES: ReadonlySet<string> = new Set([
  'HOME',
  'PATH',
  'SHELL',
  'BASH_ENV',
  'ENV',
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'GIT_ASKPASS',
  'SSH_ASKPASS',
]);

const GIT_IDENTITY_VARIABLES: ReadonlySet<string> = new Set([
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
]);

/** Owner configuration cannot replace the guest's startup, trust, or Git credential handling. */
const EnvironmentName = Schema.String.check(
  Schema.isPattern(EXECUTION_VARIABLE_NAME_PATTERN),
  Schema.makeFilter(
    (name) => {
      if (GIT_IDENTITY_VARIABLES.has(name)) {
        return true;
      }

      const isRuntimeOwned = name.startsWith('GIT_') || name.startsWith('MECHANE_');

      return !RESERVED_VARIABLES.has(name) && !isRuntimeOwned;
    },
    { expected: 'an application environment variable' },
  ),
);

const SecretReferences = Schema.Record(EnvironmentName, IntegrationSecretReference);

const WakeGrantId = Schema.optionalKey(Schema.String.check(Schema.isUUID()));

export const RestrictedCommand = wireStruct({
  fields: {
    sessionId: ManagedSessionId,
    exoWakeGrantId: WakeGrantId,
    script: boundedText({ maxBytes: Bytes.make(RESTRICTED_SCRIPT_MAX_BYTES) }),
    secrets: SecretReferences,
  },
});

export type RestrictedCommand = typeof RestrictedCommand.Type;

/** Values are public configuration; secret references resolve only inside the trusted runtime. */
export const ExecutionAccess = wireStruct({
  fields: {
    variables: Schema.Record(EnvironmentName, boundedText({ maxBytes: Bytes.make(VARIABLE_MAX_BYTES) })),
    secrets: SecretReferences,
    restrictedCommand: Schema.optionalKey(RestrictedCommand),
  },
}).check(
  Schema.makeFilter((grant) => grant.restrictedCommand === undefined || Record.keys(grant.secrets).length === 0, {
    expected: 'no ordinary command secrets with a restricted command',
  }),
);

export type ExecutionAccess = typeof ExecutionAccess.Type;

/** An owner change applies current request limits to the entire replacement grant. */
export const ExecutionAccessChange = Schema.Struct({
  /** Null revokes access for subsequent commands. */
  access: Schema.OptionFromNullOr(ExecutionAccess),
});

export type ExecutionAccessChange = typeof ExecutionAccessChange.Type;

/** Stored authority remains readable after future request limits change. */
const StoredEntries = Schema.Record(RecordText, RecordText);
const RestrictedCommandRecord = wireStruct({
  fields: { sessionId: ManagedSessionId, exoWakeGrantId: WakeGrantId, script: RecordText, secrets: StoredEntries },
});

const ExecutionAccessRecord = wireStruct({
  fields: {
    variables: StoredEntries,
    secrets: StoredEntries,
    restrictedCommand: Schema.optionalKey(RestrictedCommandRecord),
  },
});

/** Reads expose public values and secret references only. */
export const ExecutionAccessState = Schema.Struct({
  /** None means no execution access is granted; copies inherit none. */
  access: Schema.OptionFromNullOr(ExecutionAccessRecord),
});

export type ExecutionAccessState = typeof ExecutionAccessState.Type;
