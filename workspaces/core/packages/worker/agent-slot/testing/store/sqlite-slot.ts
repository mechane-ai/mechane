import { DatabaseSync } from 'node:sqlite';
import { openAgentSlotStore } from '../../src/store/slot-store.ts';

type Fixture = { readonly slot: ReturnType<typeof openAgentSlotStore>; readonly close: () => void };

export function sqliteSlot(): Fixture {
  const database = new DatabaseSync(':memory:');
  const slot = openAgentSlotStore({
    sql: {
      exec(query, ...bindings) {
        // Node SQLite runs each complete statement and its bindings from the production slot store.
        // ast-grep-ignore: sql-statement-not-literal
        const rows = database.prepare(query).all(...bindings);

        return { toArray: (): ReadonlyArray<unknown> => rows, one: (): unknown => rows[0] };
      },
    },
    transactionSync(run) {
      database.exec('BEGIN');

      try {
        const value = run();
        database.exec('COMMIT');

        return value;
      } finally {
        if (database.isTransaction) {
          database.exec('ROLLBACK');
        }
      }
    },
    getAlarm: async () => null,
    setAlarm: async () => undefined,
    deleteAlarm: async () => undefined,
  });

  return { slot, close: (): void => database.close() };
}
