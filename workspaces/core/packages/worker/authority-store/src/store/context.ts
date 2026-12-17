import type { Pool, PoolClient } from 'pg';
import { InterruptedCommit } from './errors.ts';

export type StoreClient = Pool | PoolClient;

export type StoreContext = {
  readonly client: StoreClient;
  readonly atomic: <Result>(operation: (context: StoreContext) => Promise<Result>) => Promise<Result>;
};

function transactionContext(client: PoolClient): StoreContext {
  const context: StoreContext = { client, atomic: async (operation) => await operation(context) };

  return context;
}

async function commitTransaction<Result>(pool: Pool, run: (context: StoreContext) => Promise<Result>): Promise<Result> {
  const client = await pool.connect();
  let disconnect: Error | undefined;
  let committing = false;
  let discard = false;

  // pg removes the pool's error listener while a client is checked out.
  function onDisconnect(error: Error): void {
    disconnect ??= error;
  }

  client.on('error', onDisconnect);

  try {
    await client.query('BEGIN');

    const result = await run(transactionContext(client));

    committing = true;
    await client.query('COMMIT');

    return result;
  } catch (error) {
    if (disconnect === undefined) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // A cleanup failure must not replace the error that aborted the transaction.
        discard = true;
      }
    } else if (committing && error === disconnect) {
      throw new InterruptedCommit('The database did not confirm the commit', { cause: error });
    }

    throw error;
  } finally {
    client.off('error', onDisconnect);
    client.release(discard || disconnect !== undefined);
  }
}

export function poolContext(pool: Pool): StoreContext {
  return { client: pool, atomic: async (operation) => await commitTransaction(pool, operation) };
}
