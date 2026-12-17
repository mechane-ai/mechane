import { Schema } from 'effect';

// Only a caller with an idempotent write can safely replay an unacknowledged commit.
export class InterruptedCommit extends Error {
  override readonly name = 'InterruptedCommit';
}

export const isInterruptedStoreWrite = Schema.is(
  Schema.Struct({ code: Schema.Literals(['EPIPE', '08003', '08006', '08007', '40001', '40P01', '57P01', '57P03']) }),
);

export const StoreConflict = class StoreConflictError extends Error {
  override readonly name = 'StoreConflictError';
  readonly code = 'StoreConflict';
};

export const RecordNotFound = class RecordNotFoundError extends Error {
  override readonly name = 'RecordNotFoundError';
  readonly code = 'RecordNotFound';
};

export class ProviderDispatchRefused extends Schema.TaggedError<ProviderDispatchRefused>()('ProviderDispatchRefused', {
  reason: Schema.Literals([
    'workspace_suspended',
    'mech_disabled',
    'workspace_allowance',
    'mech_allowance',
    'session_budget',
  ]),
}) {}
