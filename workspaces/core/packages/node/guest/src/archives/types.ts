import type { Bytes } from '@mechane/records';
import type { SandboxArchive } from '@mechane/sandbox-wire';
import type { Deferred, Option } from 'effect';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { WorkspaceFailed } from '../errors.ts';

/** The tar process and the completion signal used by the bounded compression pipeline. */
export type ArchiveProcess = {
  /** Standard input is absent; tar emits its archive and diagnostics through separate pipes. */
  readonly child: ChildProcessByStdio<null, Readable, Readable>;
  readonly exited: Deferred.Deferred<void, WorkspaceFailed>;
};

export type ArchiveWriteOptions = { readonly snapshotFile: Option.Option<string>; readonly isDifferential?: boolean };

/** Measurements travel with this capture only. Reusing a restored gzip does not produce a new tar stream. */
export type ArchiveCapture<T extends SandboxArchive = SandboxArchive> = {
  readonly archive: T;
  readonly tarBytes?: Bytes;
  readonly inventoryBytes?: Bytes;
  readonly estimatedTarBytes?: Bytes;
};
