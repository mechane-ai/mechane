import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const GitType = { commit: 1, tree: 2, blob: 3 } as const;
const ZERO_ID = '0000000000000000000000000000000000000000';
const PACK_HEADER = 'PACK\0\0\0\x02\0\0\0\x03';
const FIRST_SIZE_RADIX = 16;
const CONTINUATION_RADIX = 128;
const PACKET_LENGTH_BYTES = 4;
const HEX_RADIX = 16;

type ProgramCommit = {
  readonly path: string;
  readonly source: string;
  readonly parentCommitId: string | null;
  readonly timestampSeconds: number;
  readonly ref: string;
};

type GitObject = { readonly hash: string; readonly packed: Buffer };
type GitObjectInput = { readonly type: keyof typeof GitType; readonly contents: Buffer };

// Git gives the size four bits in the first byte and seven in each continuation byte.
function gitObject({ type, contents }: GitObjectInput): GitObject {
  const hash = createHash('sha1').update(`${type} ${contents.length}\0`).update(contents).digest('hex');
  const header = [GitType[type] * FIRST_SIZE_RADIX + (contents.length % FIRST_SIZE_RADIX)];
  const remainingSize = Math.floor(contents.length / FIRST_SIZE_RADIX);

  for (let remaining = remainingSize; remaining > 0; remaining = Math.floor(remaining / CONTINUATION_RADIX)) {
    const previous = header.pop() ?? 0;

    header.push(previous + CONTINUATION_RADIX, remaining % CONTINUATION_RADIX);
  }

  return { hash, packed: Buffer.concat([Buffer.from(header), deflateSync(contents)]) };
}

// The binding reads objects but writes require a Git v1 receive-pack request.
// A zero old ID creates a tag only if it does not already exist.
export function programPack({ path, source, parentCommitId, timestampSeconds, ref }: ProgramCommit) {
  const blob = gitObject({ type: 'blob', contents: Buffer.from(source) });
  const entry = Buffer.concat([Buffer.from(`100644 ${path}\0`), Buffer.from(blob.hash, 'hex')]);
  const tree = gitObject({ type: 'tree', contents: entry });
  const identity = `mechane <programs@mechane.invalid> ${timestampSeconds} +0000`;
  const lines = [`tree ${tree.hash}`];

  if (parentCommitId !== null) {
    lines.push(`parent ${parentCommitId}`);
  }

  lines.push(`author ${identity}`, `committer ${identity}`, '', `Save ${path}`, '');

  const commit = gitObject({ type: 'commit', contents: Buffer.from(lines.join('\n')) });
  const header = Buffer.from(PACK_HEADER, 'binary');
  const pack = Buffer.concat([header, commit.packed, tree.packed, blob.packed]);
  const checksum = createHash('sha1').update(pack).digest();
  const command = `${ZERO_ID} ${commit.hash} ${ref}\0report-status\n`;
  const length = (Buffer.byteLength(command) + PACKET_LENGTH_BYTES)
    .toString(HEX_RADIX)
    .padStart(PACKET_LENGTH_BYTES, '0');
  const body = Buffer.concat([Buffer.from(`${length}${command}0000`), pack, checksum]);

  return { body, treeHash: tree.hash };
}
