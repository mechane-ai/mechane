import { Bytes, BYTES_PER_KIBIBYTE } from '@mechane/records';
import type { BigIntStats } from 'node:fs';
import { TAR_BLOCK_BYTES, TAR_END_BYTES } from './constants.ts';

const TAR_NAME_BYTES = 100;
const TAR_RECORD_BYTES = 10 * BYTES_PER_KIBIBYTE;

type Entry = { readonly relative: Buffer; readonly metadata: BigIntStats };
type TarEstimate = { readonly add: (entry: Entry) => void; readonly bytes: () => Bytes };

/** Estimate a full GNU tar from the existing walk. Incremental directory listings and link order can differ. */
export function tarEstimate(): TarEstimate {
  const links = new Map<string, number>();
  const state = { bytes: TAR_END_BYTES };

  const add: TarEstimate['add'] = ({ relative, metadata }) => {
    if (metadata.isSocket()) {
      return;
    }

    const nameBytes = relative.byteLength + Number(metadata.isDirectory());

    state.bytes += TAR_BLOCK_BYTES + longNameBytes({ bytes: nameBytes });

    if (metadata.isDirectory()) {
      return;
    }

    if (metadata.nlink > 1n) {
      const key = inodeKey(metadata);
      const targetBytes = links.get(key);

      if (targetBytes !== undefined) {
        state.bytes += longNameBytes({ bytes: targetBytes });

        return;
      }

      links.set(key, nameBytes);
    }

    const bytes = Number(metadata.size);

    if (metadata.isFile()) {
      state.bytes += paddedBytes({ bytes });
    }

    if (metadata.isSymbolicLink()) {
      state.bytes += longNameBytes({ bytes });
    }
  };

  const bytes: TarEstimate['bytes'] = () => Bytes.make(Math.ceil(state.bytes / TAR_RECORD_BYTES) * TAR_RECORD_BYTES);

  return { add, bytes };
}

function inodeKey({ dev, ino }: BigIntStats): string {
  return `${dev}:${ino}`;
}

type Size = { readonly bytes: number };

function paddedBytes({ bytes }: Size): number {
  return Math.ceil(bytes / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
}

function longNameBytes({ bytes }: Size): number {
  if (bytes <= TAR_NAME_BYTES) {
    return 0;
  }

  return TAR_BLOCK_BYTES + paddedBytes({ bytes: bytes + 1 });
}
