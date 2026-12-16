import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import type { SqliteDatabase, SqliteExecutor } from '@earendil-works/pi-durable/storage/sqlite';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';

function unavailable(): never {
  return failManagedRequest(HttpStatusCode.Unavailable, 'The session storage requires initialization');
}

function readOnly(executor: SqliteExecutor): SqliteExecutor {
  // Pi checks the schema version after two idempotent bootstrap statements. Skip both
  // so a missing version fails its lookup, and refuse any migration that follows.
  return {
    exec: async (statement) => {
      if (!/^CREATE\s+TABLE IF NOT EXISTS durable_schema\s*\(/u.test(statement)) {
        unavailable();
      }
    },
    run: async (statement) => {
      if (statement !== 'INSERT OR IGNORE INTO durable_schema (singleton, version) VALUES (1, 0)') {
        unavailable();
      }
    },
    runCounted: unavailable,
    get: executor.get.bind(executor),
    all: executor.all.bind(executor),
  };
}

export async function openPassiveSessionStorage(database: SqliteDatabase): Promise<SqliteStorage> {
  try {
    return await SqliteStorage.open({
      ...readOnly(database),
      transaction: (operation) => database.transaction((transaction) => operation(readOnly(transaction))),
      close: () => database.close(),
    });
  } catch {
    return unavailable();
  }
}
