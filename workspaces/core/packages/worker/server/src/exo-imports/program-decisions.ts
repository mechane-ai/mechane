import { RandomId } from '@mechane/records';
import { Result, Schema } from 'effect';

const CHANGE_LIMIT = 20;
const Field = Schema.Literals([
  'title',
  'description',
  'priority',
  'labels',
  'scheduledDate',
  'dueDate',
  'completed',
  'projectId',
  'parentId',
]);
const Fields = Schema.Array(Field).check(Schema.isUnique(), Schema.isMaxLength(Field.literals.length));
const Change = Schema.Struct({
  changeId: RandomId,
  changedInExo: Fields,
  changedInTodoist: Fields,
  eligible: Schema.Boolean,
});
export const Changes = Schema.NonEmptyArray(Change).check(
  Schema.isMaxLength(CHANGE_LIMIT),
  Schema.makeFilter((changes) => new Set(changes.map((change) => change.changeId)).size === changes.length),
);
export type Changes = typeof Changes.Type;

const Decision = Schema.Struct({ changeId: RandomId, action: Schema.Literals(['review', 'use-todoist', 'use-exo']) });
const Output = Schema.Struct({ decisions: Schema.NonEmptyArray(Decision).check(Schema.isMaxLength(CHANGE_LIMIT)) });
const decodeOutput = Schema.decodeUnknownResult(Output, { onExcessProperty: 'error' });

type ReadDecisionsInput = { readonly changes: Changes; readonly output: unknown };

export function readDecisions({ changes, output }: ReadDecisionsInput) {
  const result = decodeOutput(output);
  if (Result.isFailure(result)) return null;
  const { decisions } = result.success;
  const batch = new Map(changes.map((change) => [change.changeId, change]));
  for (const { changeId, action } of decisions) {
    const change = batch.get(changeId);
    if (change === undefined) return null;
    if (action !== 'review' && !change.eligible) return null;
    if (action === 'use-todoist' && (change.changedInTodoist.length === 0 || change.changedInExo.length > 0))
      return null;
    if (action === 'use-exo' && (change.changedInExo.length === 0 || change.changedInTodoist.length > 0)) return null;
    batch.delete(changeId);
  }

  return batch.size === 0 ? decisions : null;
}

const decodeInput = Schema.decodeUnknownResult(Schema.Struct({ changes: Changes }), { onExcessProperty: 'error' });

export function todoistTestValidator(input: unknown) {
  const decoded = decodeInput(input);
  if (Result.isFailure(decoded)) return null;

  const { changes } = decoded.success;

  return (output: unknown) => readDecisions({ changes, output }) !== null;
}
