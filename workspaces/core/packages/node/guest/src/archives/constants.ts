import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { Duration } from 'effect';

export const TAR_BLOCK_BYTES = 512;
/** A tar archive ends with two zero-filled blocks, even when it contains no files. */
export const TAR_END_BYTES = BYTES_PER_KIBIBYTE;

/** The maximum time allowed for a guest archive operation. */
export const WORKSPACE_TRANSFER_TIMEOUT = Duration.minutes(5);
/** The compressed tar filename stored outside the workspace home. */
export const ARCHIVE_FILE = 'archive.tar.gz';
