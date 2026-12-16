import { Bytes, BYTES_PER_KIBIBYTE, BYTES_PER_MEBIBYTE } from '@mechane/records';
import { WORKSPACE_MAX_BYTES } from '@mechane/sandbox-wire';
import { Array, Option } from 'effect';
import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const INVENTORY_MAX_ENTRIES = 250_000;
const INVENTORY_MAX_PATH_BYTES = 32 * BYTES_PER_MEBIBYTE;
const ENTRIES_PER_BATCH = 24;
const SMALL_FILE_BYTES = 256 * BYTES_PER_KIBIBYTE;
const NANOSECONDS_PER_SECOND = 1_000_000_000n;
const CURSOR_SECONDS = /^GNU tar-[^\n]+-2\n(-?[0-9]+)$/u;
const CURSOR_NANOSECONDS = /^[0-9]+$/u;
const CURSOR_SEPARATOR = '\0';
const CURSOR_HEADER_MAX_BYTES = 100;
const SEPARATOR = Buffer.from('/');
const ROOT = Buffer.from('.');

export type WorkspaceInventory = {
  readonly fingerprints: ReadonlyMap<string, string>;
  /** Sum of lstat sizes from the current walk. Headers, padding and hard links differ in a tar stream. */
  readonly payloadBytes: Bytes;
};

type IncrementalCheck = {
  readonly inventory: WorkspaceInventory['fingerprints'];
  readonly cutoff: Option.Option<bigint>;
};

type InventoryInput = {
  readonly home: string;
  readonly signal: AbortSignal;
  readonly check: Option.Option<IncrementalCheck>;
};

/**
 * Files older than the actual tar cutoff can be omitted. Compare their bytes and metadata against the full archive's
 * inventory even if the filesystem clock temporarily went backwards between checkpoints.
 */
export async function inventoryWorkspace({
  home,
  signal,
  check,
}: InventoryInput): Promise<Option.Option<WorkspaceInventory>> {
  const base = Buffer.from(home);
  const inventory = new Map<string, string>();
  const state = { entries: 0, pathBytes: 0, payloadBytes: 0n };
  const root = await workspaceEntry({ base, relative: ROOT, signal });
  const batches = workspaceEntryBatches({ base, roots: [root], signal });

  const remember: CheckEntryInput['remember'] = ({ key, fingerprint }) => {
    inventory.set(key, fingerprint);
  };

  const verify: (entry: WorkspaceEntry) => Promise<boolean> = (entry) => checkEntry({ entry, remember, check, signal });

  const accepts: (entries: ReadonlyArray<WorkspaceEntry>) => boolean = (entries) => {
    state.entries += entries.length;

    for (const entry of entries) {
      state.pathBytes += entry.relative.byteLength;
      state.payloadBytes += entry.metadata.size;
    }

    return (
      state.entries <= INVENTORY_MAX_ENTRIES &&
      state.pathBytes <= INVENTORY_MAX_PATH_BYTES &&
      state.payloadBytes <= WORKSPACE_MAX_BYTES
    );
  };

  const verifyBatch: (entries: ReadonlyArray<WorkspaceEntry>) => Promise<boolean> = async (entries) => {
    if (!accepts(entries)) {
      return false;
    }

    const candidates = entries.map(verify);
    const verified = await Promise.all(candidates);

    return verified.every(Boolean);
  };

  for await (const entries of batches) {
    const isVerified = await verifyBatch(entries);

    if (!isVerified) {
      return Option.none();
    }
  }

  if (Option.exists(check, (value) => Option.isNone(value.cutoff) && value.inventory.size !== state.entries)) {
    return Option.none();
  }

  return Option.some({ fingerprints: inventory, payloadBytes: Bytes.make(Number(state.payloadBytes)) });
}

type WalkInput = Pick<InventoryInput, 'signal'> & { readonly base: Buffer; readonly relative: Buffer };

type WorkspaceEntry = EntryInput & { readonly path: Buffer; readonly relative: Buffer };

async function workspaceEntry({ base, relative, signal }: WalkInput): Promise<WorkspaceEntry> {
  signal.throwIfAborted();

  const path = Buffer.concat([base, SEPARATOR, relative]);
  const metadata = await lstat(path, { bigint: true });

  return { path, relative, metadata };
}

type WalkBatchInput = Pick<WalkInput, 'base' | 'signal'> & { readonly roots: ReadonlyArray<WorkspaceEntry> };

async function* workspaceEntryBatches({
  base,
  roots,
  signal,
}: WalkBatchInput): AsyncGenerator<ReadonlyArray<WorkspaceEntry>> {
  yield roots;

  for (const root of roots) {
    if (root.metadata.isDirectory()) {
      yield* workspaceDirectoryBatches({ base, root, signal });
    }
  }
}

type DirectoryBatchInput = Pick<WalkInput, 'base' | 'signal'> & { readonly root: WorkspaceEntry };

async function* workspaceDirectoryBatches({
  base,
  root,
  signal,
}: DirectoryBatchInput): AsyncGenerator<ReadonlyArray<WorkspaceEntry>> {
  const children = await readdir(root.path, { encoding: 'buffer' });
  const batches = Array.chunksOf(children, ENTRIES_PER_BATCH);

  const read: (child: Buffer) => Promise<WorkspaceEntry> = (child) => {
    const relative = Buffer.concat([root.relative, SEPARATOR, child]);

    return workspaceEntry({ base, relative, signal });
  };

  for (const batch of batches) {
    const reads = batch.map(read);
    const descendants = await Promise.all(reads);

    yield* workspaceEntryBatches({ base, roots: descendants, signal });
  }
}

type Fingerprint = { readonly key: string; readonly fingerprint: string };

type CheckEntryInput = Pick<InventoryInput, 'check' | 'signal'> & {
  readonly entry: WorkspaceEntry;
  readonly remember: (entry: Fingerprint) => void;
};

async function checkEntry({ entry, remember, check, signal }: CheckEntryInput): Promise<boolean> {
  const { path, metadata, relative } = entry;

  // GNU tar omits sockets but can keep the file that previously occupied the path, including after a directory rename.
  if (metadata.isSocket()) {
    return Option.isNone(check);
  }

  const cutoff = Option.flatMap(check, (value) => value.cutoff);
  const newer = Option.exists(cutoff, (value) => isNewer({ metadata, cutoff: value }));

  if (newer) {
    return true;
  }

  const key = relative.toString('base64');
  const fingerprint = await fingerprintEntry({ path, metadata, signal });

  if (Option.isSome(check)) {
    return check.value.inventory.get(key) === fingerprint;
  }

  remember({ key, fingerprint });

  return true;
}

type CutoffInput = { readonly cursor: Buffer };

/** Reads only the fixed header of GNU snapshot format 2, including its precise backup start time. */
export function incrementalCutoff({ cursor }: CutoffInput): Option.Option<bigint> {
  const header = cursor.toString('ascii', 0, CURSOR_HEADER_MAX_BYTES);
  const [startTime, remaining] = header.split(CURSOR_SEPARATOR);
  const line = Option.fromUndefinedOr(startTime);
  const nanoseconds = Option.fromUndefinedOr(remaining);

  if (Option.isNone(line) || Option.isNone(nanoseconds) || !CURSOR_NANOSECONDS.test(nanoseconds.value)) {
    return Option.none();
  }

  const matching = CURSOR_SECONDS.exec(line.value);
  const match = Option.fromNullishOr(matching);

  if (Option.isNone(match)) {
    return Option.none();
  }

  const seconds = Option.fromUndefinedOr(match.value[1]);

  if (Option.isNone(seconds)) {
    return Option.none();
  }

  const cutoff = BigInt(seconds.value) * NANOSECONDS_PER_SECOND + BigInt(nanoseconds.value);

  return Option.some(cutoff);
}

type EntryInput = { readonly metadata: BigIntStats };
type TimestampCheck = EntryInput & { readonly cutoff: bigint };

function isNewer({ metadata, cutoff }: TimestampCheck): boolean {
  return metadata.mtimeNs > cutoff || metadata.ctimeNs > cutoff;
}

type FingerprintInput = EntryInput & { readonly path: Buffer; readonly signal: AbortSignal };

async function fingerprintEntry({ metadata, path, signal }: FingerprintInput): Promise<string> {
  const hash = createHash('sha256');

  const attributes = [
    metadata.dev,
    metadata.ino,
    metadata.mode,
    metadata.uid,
    metadata.gid,
    metadata.nlink,
    metadata.mtimeNs,
    metadata.size,
    metadata.rdev,
  ];

  const fingerprint = attributes.join('/');

  hash.update(fingerprint);

  if (metadata.isFile()) {
    if (metadata.size <= SMALL_FILE_BYTES) {
      const contents = await readFile(path, { signal });

      hash.update(contents);
    } else {
      const stream = createReadStream(path, { signal });

      await pipeline(stream, hash, { end: false, signal });
    }
  }

  if (metadata.isSymbolicLink()) {
    const target = await readlink(path, { encoding: 'buffer' });

    hash.update(target);
  }

  return hash.digest('hex');
}
