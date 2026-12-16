import { BYTES_PER_KIBIBYTE, RecordId } from '@mechane/records';
import { CheckpointFailureClass, WorkspaceStep } from '@mechane/sandbox-wire';
import { Duration, Option } from 'effect';
import assert from 'node:assert/strict';
import { link, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inventoryWorkspace } from '../src/archives/incremental-inventory.ts';
import { requireStagingSpace } from '../src/archives/staging-space.ts';
import { WorkspaceFailed } from '../src/errors.ts';

const TEST_TIMEOUT = Duration.seconds(5);
const LINKED_FILE_BYTES = 14 * BYTES_PER_KIBIBYTE;
const SMALL_FILES = 6;
const EXPECTED_TAR_BYTES = 30 * BYTES_PER_KIBIBYTE;

function main(): void {
  const timeout = Duration.toMillis(TEST_TIMEOUT);

  void test(
    'a differential estimates full tar padding and counts hard-linked data once',
    { timeout },
    async (context) => {
      const temporary = tmpdir();
      const prefix = join(temporary, 'mechane-home-');
      const home = await mkdtemp(prefix);

      context.after(() => rm(home, { recursive: true }));
      const first = join(home, 'first');
      const second = join(home, 'second');
      const contents = Buffer.alloc(LINKED_FILE_BYTES);

      await writeFile(first, contents);
      await link(first, second);

      for (let index = 0; index < SMALL_FILES; index += 1) {
        const name = String(index);
        const path = join(home, name);

        await writeFile(path, 'x');
      }

      const check = Option.none();
      const result = await inventoryWorkspace({ home, signal: context.signal, check });

      assert.ok(Option.isSome(result));
      assert.equal(result.value.estimatedTarBytes, EXPECTED_TAR_BYTES);
    },
  );

  void test('insufficient staging space reports a disk refusal before a write', { timeout }, async () => {
    const directory = tmpdir();
    const generation = RecordId.make(crypto.randomUUID());
    const step = WorkspaceStep.Archive;
    const bytes = Number.MAX_SAFE_INTEGER;
    const check = requireStagingSpace({ generation, step, directory, bytes });

    await assert.rejects(check, (failure: unknown) => {
      assert.ok(failure instanceof WorkspaceFailed);
      assert.equal(failure.evidence?.failureClass, CheckpointFailureClass.StagingDisk);
      assert.equal(failure.evidence?.bytes, bytes);

      return true;
    });
  });
}

main();
