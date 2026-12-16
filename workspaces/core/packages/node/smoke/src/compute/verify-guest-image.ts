import { SHA256_DIGEST_PATTERN } from '@mechane/records';
import { Schema } from 'effect';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const INSPECTION_TIMEOUT_MS = 30_000;
const LinuxPlatform = Schema.String.check(Schema.isPattern(/^linux\/[a-z0-9_]+$/u));
const ManifestDigest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));
const execute = promisify(execFile);

type GuestImageInput = { readonly containerId: string; readonly guestImage: string };

async function inspect(args: ReadonlyArray<string>): Promise<string> {
  const { stdout } = await execute('docker', args, { timeout: INSPECTION_TIMEOUT_MS });

  return stdout.trim();
}

// Celld can reuse the same platform manifest from a different build's attestation index.
export async function verifyGuestImage({ containerId, guestImage }: GuestImageInput): Promise<void> {
  const selected = await inspect(['image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', guestImage]);
  const platform = Schema.decodeUnknownSync(LinuxPlatform)(selected);

  const expected = await inspect([
    'image',
    'inspect',
    '--platform',
    platform,
    '--format',
    '{{.Descriptor.digest}}',
    guestImage,
  ]);
  const running = await inspect([
    'container',
    'inspect',
    '--format',
    '{{.ImageManifestDescriptor.Digest}}',
    containerId,
  ]);

  assert.equal(Schema.decodeUnknownSync(ManifestDigest)(running), Schema.decodeUnknownSync(ManifestDigest)(expected));
}
