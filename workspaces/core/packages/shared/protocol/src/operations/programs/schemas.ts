import {
  boundedText,
  Bytes,
  BYTES_PER_KIBIBYTE,
  ManagedAgentId,
  ManagedSessionId,
  RecordId,
  SHA256_PATTERN,
  wireStruct,
} from '@mechane/records';
import { Schema } from 'effect';
import { RoutineRecordId } from '../routines/schemas.ts';
import { boundedJson } from './bounded-json.ts';

export const PROGRAM_SOURCE_MAX_BYTES = Bytes.make(64 * BYTES_PER_KIBIBYTE);
export const PROGRAM_INPUT_MAX_BYTES = Bytes.make(64 * BYTES_PER_KIBIBYTE);
export const PROGRAM_OUTPUT_MAX_BYTES = Bytes.make(64 * BYTES_PER_KIBIBYTE);

export const ProgramName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,62}$/u));
export type ProgramName = typeof ProgramName.Type;
export const ProgramRevisionId = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));
export type ProgramRevisionId = typeof ProgramRevisionId.Type;
export const ProgramSource = boundedText({ maxBytes: PROGRAM_SOURCE_MAX_BYTES });
export type ProgramSource = typeof ProgramSource.Type;

const digest = Schema.String.check(Schema.isPattern(SHA256_PATTERN));
const timestamp = Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u));

export const ProgramInput = boundedJson({ maxBytes: PROGRAM_INPUT_MAX_BYTES });
export type ProgramInput = typeof ProgramInput.Type;
export const ProgramOutput = boundedJson({ maxBytes: PROGRAM_OUTPUT_MAX_BYTES });
export type ProgramOutput = typeof ProgramOutput.Type;

export const ProgramAccess = wireStruct({
  fields: {
    agentId: ManagedAgentId,
    name: ProgramName,
    authors: Schema.Array(wireStruct({ fields: { sessionId: ManagedSessionId, canActivate: Schema.Boolean } })),
    executions: Schema.Array(wireStruct({ fields: { grantId: RoutineRecordId, sessionId: ManagedSessionId } })),
  },
});
export type ProgramAccess = typeof ProgramAccess.Type;

export const ProgramPermission = wireStruct({ fields: { isEnabled: Schema.Boolean } });

export const Program = wireStruct({
  fields: {
    agentId: ManagedAgentId,
    name: ProgramName,
    headRevision: ProgramRevisionId,
    activeRevision: Schema.OptionFromNullOr(ProgramRevisionId),
    updatedAt: timestamp,
  },
});
export type Program = typeof Program.Type;

export const ProgramRevision = wireStruct({
  fields: {
    revision: ProgramRevisionId,
    parentRevision: Schema.OptionFromNullOr(ProgramRevisionId),
    digest,
    createdAt: timestamp,
    tested: Schema.Boolean,
  },
});
export type ProgramRevision = typeof ProgramRevision.Type;

export const ProgramDetail = wireStruct({
  fields: {
    program: Program,
    revision: ProgramRevision,
    source: ProgramSource,
    history: Schema.Array(ProgramRevision),
  },
});
export type ProgramDetail = typeof ProgramDetail.Type;

export const ProgramRunId = RecordId.pipe(Schema.brand('ProgramRunId'));
export type ProgramRunId = typeof ProgramRunId.Type;
const mode = { Test: 'test', Live: 'live' } as const;
const executionFailed = 'execution_failed';

const runFields = {
  runId: ProgramRunId,
  batchId: Schema.OptionFromNullOr(digest),
  inputDigest: digest,
  revision: ProgramRevisionId,
  mode: Schema.Enum(mode),
  startedAt: timestamp,
  finishedAt: Schema.OptionFromNullOr(timestamp),
  error: Schema.OptionFromNullOr(Schema.Literal(executionFailed)),
} as const;

export const ProgramRun = wireStruct({ fields: { ...runFields, output: ProgramOutput } });
export type ProgramRun = typeof ProgramRun.Type;

// Only the immediate test response can carry a result. Historical runs must never expose private output.
const receipt = wireStruct({ fields: { ...runFields, output: Schema.Null } });
export const ProgramRunList = wireStruct({ fields: { runs: Schema.Array(receipt) } });
export type ProgramRunList = typeof ProgramRunList.Type;

export const ProgramList = wireStruct({ fields: { programs: Schema.Array(Program) } });
export type ProgramList = typeof ProgramList.Type;
