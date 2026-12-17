import { Schema } from 'effect';
import type { SlotAttemptInput, SlotHolderInput, SlotRecoverInput, SlotReleaseInput } from '../protocol.ts';

const FenceRow = Schema.Struct({
  generation: Schema.Int,
  attempt: Schema.Int,
  closed: Schema.Literals([0, 1]),
  granted_epoch: Schema.NullOr(Schema.Int),
});

export class SlotRetiredError extends Error {
  override readonly name = 'SlotRetiredError';

  constructor() {
    super('The managed session is retired');
  }
}

export class SlotSupersededError extends Error {
  override readonly name = 'SlotSupersededError';

  constructor() {
    super('The agent slot request was superseded');
  }
}

export type FenceStorage = {
  readonly sql: {
    readonly exec: (
      query: string,
      ...bindings: ReadonlyArray<string | number | null>
    ) => { readonly one: () => unknown; readonly toArray: () => ReadonlyArray<unknown> };
  };
};
type FenceInput<T> = FenceStorage & { readonly input: T };
type HolderFence = FenceStorage & SlotHolderInput;
type GrantInput = HolderFence & { readonly epoch: number };
type CloseInput = HolderFence & { readonly attempt: number };

// Queue entries and promises belong to the holder. Keep the latest attempt through
// expiry so a late release can still close it until a newer grant takes its place.
export function ensureSlotFences({ sql }: FenceStorage): void {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS slot_retired (
      holder_id TEXT PRIMARY KEY
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS slot_fence (
      holder_id TEXT PRIMARY KEY,
      generation INTEGER NOT NULL,
      attempt INTEGER NOT NULL,
      closed INTEGER NOT NULL,
      granted_epoch INTEGER
    )`,
  );
}

function read({ sql, holderId }: HolderFence) {
  const rows = sql
    .exec(
      `SELECT generation, attempt, closed, granted_epoch FROM slot_fence f
       WHERE f.holder_id = ? AND NOT EXISTS (SELECT 1 FROM slot_retired r WHERE r.holder_id = f.holder_id)`,
      holderId,
    )
    .toArray();

  if (rows.length === 0) {
    return;
  }

  return Schema.decodeUnknownSync(FenceRow)(rows[0]);
}

function requireLive({ sql, holderId }: HolderFence): void {
  const rows = sql.exec('SELECT holder_id FROM slot_retired WHERE holder_id = ? LIMIT 1', holderId).toArray();

  if (rows.length > 0) {
    throw new SlotRetiredError();
  }
}

export function recoverGeneration({ sql, input }: FenceInput<SlotRecoverInput>): boolean {
  const prior = read({ sql, holderId: input.holderId });

  if (prior === undefined) {
    requireLive({ sql, holderId: input.holderId });
  } else if (prior.generation > input.generation) {
    throw new SlotSupersededError();
  } else if (prior.generation === input.generation) {
    return false;
  }

  sql.exec(
    `INSERT INTO slot_fence (holder_id, generation, attempt, closed) VALUES (?, ?, 0, 1)
     ON CONFLICT(holder_id) DO UPDATE SET generation = excluded.generation, attempt = 0, closed = 1, granted_epoch = NULL`,
    input.holderId,
    input.generation,
  );

  return true;
}

export function beginAttempt({ sql, input }: FenceInput<SlotAttemptInput>): boolean {
  const prior = read({ sql, holderId: input.holderId });

  if (prior === undefined) {
    requireLive({ sql, holderId: input.holderId });
    throw new SlotSupersededError();
  }

  if (prior.generation !== input.generation || prior.attempt > input.attempt) {
    throw new SlotSupersededError();
  }

  if (prior.attempt === input.attempt) {
    if (prior.closed === 1) {
      throw new SlotSupersededError();
    }

    return false;
  }

  sql.exec(
    'UPDATE slot_fence SET attempt = ?, closed = 0, granted_epoch = NULL WHERE holder_id = ?',
    input.attempt,
    input.holderId,
  );

  return prior.closed === 0;
}

export function recordGrant({ sql, holderId, epoch }: GrantInput): void {
  sql.exec('UPDATE slot_fence SET granted_epoch = ? WHERE holder_id = ?', epoch, holderId);
}

function close({ sql, holderId, attempt }: CloseInput): void {
  sql.exec(
    'UPDATE slot_fence SET attempt = ?, closed = 1, granted_epoch = NULL WHERE holder_id = ?',
    attempt,
    holderId,
  );
}

export function cancelAttempt({ sql, input }: FenceInput<SlotAttemptInput>): boolean {
  const prior = read({ sql, holderId: input.holderId });

  if (prior?.generation !== input.generation || input.attempt < prior.attempt) {
    return false;
  }

  if (input.attempt === prior.attempt && prior.closed === 1) {
    return false;
  }

  // Cancellation can arrive before the acquire it withdraws.
  close({ sql, holderId: input.holderId, attempt: input.attempt });

  return true;
}

export function releaseAttempt({ sql, input }: FenceInput<SlotReleaseInput>): boolean {
  const prior = read({ sql, holderId: input.holderId });

  if (prior?.granted_epoch !== input.expectedEpoch || prior.closed === 1) {
    return false;
  }

  close({ sql, holderId: input.holderId, attempt: prior.attempt });

  return true;
}

export function retireHolder({ sql, holderId }: HolderFence): void {
  sql.exec('INSERT OR IGNORE INTO slot_retired (holder_id) VALUES (?)', holderId);
  sql.exec('DELETE FROM slot_fence WHERE holder_id = ?', holderId);
}
