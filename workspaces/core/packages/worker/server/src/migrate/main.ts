import { migrateControlStore, postgresMigrations } from '@mechane/control-store';
import { Redacted } from 'effect';
import { writeFile } from 'node:fs/promises';
import { loadMigrationDescriptionPath, loadMigrationSettings } from '../settings/database.ts';

async function main(): Promise<void> {
  const path = loadMigrationDescriptionPath();

  if (path !== undefined) {
    const json = JSON.stringify(postgresMigrations);

    await writeFile(path, `${json}\n`);

    return;
  }

  const settings = loadMigrationSettings();

  await migrateControlStore({ databaseUrl: Redacted.value(settings.databaseUrl) });
}

await main();
