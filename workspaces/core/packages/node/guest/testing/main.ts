import { RecordId } from '@mechane/records';
import { Duration, Effect } from 'effect';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { verifyPortableWorkspace, WorkspaceVerificationFailed } from '../src/archives/verify-portable-workspace.ts';

const TEST_LIMIT_SECONDS = 15;
const PROBE_MODE = 0o700;
const GZIP_TIMESTAMP_OFFSET = 4;

function digest(contents: string | Buffer): string {
  return createHash('sha256').update(contents).digest('hex');
}

function main(): void {
  const limit = Duration.seconds(TEST_LIMIT_SECONDS);
  const timeout = Duration.toMillis(limit);

  void test(
    'offline restore requires pinned archive bytes and a regular file inside the restored copy',
    { timeout },
    async (context) => {
      const temporary = tmpdir();
      const base = await realpath(temporary);
      const prefix = join(base, 'portable-restore-');
      const root = await mkdtemp(prefix);

      context.after(() => rm(root, { recursive: true, force: true }));

      const generation = RecordId.make(crypto.randomUUID());
      const directory = join(root, generation);
      const home = join(root, 'home');
      const part = join(directory, '000000');
      const manifestPath = join(directory, 'manifest.json');
      const probe = join(home, 'probe');
      const outside = join(home, 'outside');
      const contents = 'private probe';
      const expected = digest(contents);

      await mkdir(directory);
      await mkdir(home);
      await writeFile(probe, contents, { mode: PROBE_MODE });
      await symlink(probe, outside);

      const body = execFileSync('tar', ['-czf', '-', '-C', home, '.'], { env: { PATH: '/usr/bin:/bin' }, timeout });
      const archive = { bytes: body.length, parts: 1, sha256: digest(body) };
      const manifest = JSON.stringify({ generation, parent: null, archive });

      await writeFile(manifestPath, manifest);
      await writeFile(part, body);

      const pin = digest(manifest);
      const verify = verifyPortableWorkspace({ root, args: [generation, pin, 'probe', expected] });
      const link = verifyPortableWorkspace({ root, args: [generation, pin, 'outside', expected] });
      const wrongFile = verifyPortableWorkspace({ root, args: [generation, pin, 'probe', archive.sha256] });
      const unpinned = verifyPortableWorkspace({ root, args: [generation, archive.sha256] });
      const restored = await Effect.runPromise(verify);

      assert.deepEqual(restored.verifiedFile, { bytes: contents.length, mode: '0700' });
      await assert.rejects(Effect.runPromise(link), WorkspaceVerificationFailed);
      await assert.rejects(Effect.runPromise(wrongFile), WorkspaceVerificationFailed);
      await assert.rejects(Effect.runPromise(unpinned), WorkspaceVerificationFailed);

      // Changing gzip's timestamp leaves the restored bytes identical but breaks the archive commitment.
      body.writeUInt32LE(1, GZIP_TIMESTAMP_OFFSET);
      await writeFile(part, body);
      await assert.rejects(Effect.runPromise(verify), WorkspaceVerificationFailed);

      const truncated = gzipSync('not tar');
      const segment = { bytes: truncated.length, parts: 1, sha256: digest(truncated) };
      const incomplete = JSON.stringify({ generation, parent: null, archive: segment });
      const commitment = digest(incomplete);
      const check = verifyPortableWorkspace({ root, args: [generation, commitment] });

      await writeFile(manifestPath, incomplete);
      await writeFile(part, truncated);
      await assert.rejects(Effect.runPromise(check), WorkspaceVerificationFailed);
    },
  );
}

main();
