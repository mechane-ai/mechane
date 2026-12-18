import { Schema } from 'effect';

export class ProgramExecutionFailed extends Schema.TaggedError<ProgramExecutionFailed>()(
  'ProgramExecutionFailed',
  {},
) {}
