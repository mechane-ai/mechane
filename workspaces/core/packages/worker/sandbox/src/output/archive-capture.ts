import { Bytes, HttpHeader } from '@mechane/records';
import { checkpointSaveSummary, WORKSPACE_ARCHIVE_MAX_BYTES, WORKSPACE_MAX_BYTES } from '@mechane/sandbox-wire';
import type { SandboxArchive } from '@mechane/sandbox-wire';
import { Option, Schema } from 'effect';

const DECIMAL_BYTES = /^(?:0|[1-9][0-9]{0,9})$/u;
const PRESSURE_RATIO = 0.8;
const TAR_WARNING_BYTES = WORKSPACE_MAX_BYTES * PRESSURE_RATIO;
const GZIP_WARNING_BYTES = WORKSPACE_ARCHIVE_MAX_BYTES * PRESSURE_RATIO;

// A small differential can fit even when the next full archive would exceed the limit.
const ESTIMATE_MAX_BYTES = 2 * WORKSPACE_MAX_BYTES;

type Measurement = { readonly name: HttpHeader; readonly response: Response };
type CaptureInput = { readonly archive: SandboxArchive; readonly response: Response };
type Capture = Pick<ReturnType<typeof checkpointSaveSummary>, 'mode' | 'bytes'> & {
  readonly tar: Option.Option<Bytes>;
  readonly inventory: Option.Option<Bytes>;
  readonly estimatedTar: Option.Option<Bytes>;
  readonly isUnderPressure: boolean;
};

function measuredBytes({ response, name }: Measurement): Option.Option<Bytes> {
  const value = response.headers.get(name);

  if (value === null || !DECIMAL_BYTES.test(value)) {
    return Option.none();
  }

  const count = Number(value);
  const isEstimate = name === HttpHeader.MechaneCheckpointEstimatedTarBytes;

  if (!Schema.is(Bytes)(count) || count > ESTIMATE_MAX_BYTES) {
    return Option.none();
  }

  if (!isEstimate && count > WORKSPACE_MAX_BYTES) {
    return Option.none();
  }

  return Option.some(count);
}

function homeEstimate({ archive, response }: CaptureInput): Pick<Capture, 'inventory' | 'estimatedTar'> {
  if (!('baseline' in archive)) {
    return { inventory: Option.none(), estimatedTar: Option.none() };
  }

  const inventory = measuredBytes({ response, name: HttpHeader.MechaneCheckpointInventoryBytes });
  const estimatedTar = measuredBytes({ response, name: HttpHeader.MechaneCheckpointEstimatedTarBytes });

  return { inventory, estimatedTar };
}

export function archiveCapture({ archive, response }: CaptureInput): Option.Option<Capture> {
  const { mode, bytes } = checkpointSaveSummary({ archive });
  const tar = measuredBytes({ response, name: HttpHeader.MechaneCheckpointTarBytes });
  const { estimatedTar, inventory } = homeEstimate({ archive, response });
  const home = Option.orElse(estimatedTar, () => inventory);
  const hasGzipPressure = bytes >= GZIP_WARNING_BYTES;

  if (Option.isNone(tar) && Option.isNone(home) && !hasGzipPressure) {
    return Option.none();
  }

  const hasTarPressure = Option.exists(tar, (count) => count >= TAR_WARNING_BYTES);
  const hasHomePressure = Option.exists(home, (count) => count >= TAR_WARNING_BYTES);
  const isUnderPressure = hasTarPressure || hasHomePressure || hasGzipPressure;

  return Option.some({ mode, bytes, tar, inventory, estimatedTar, isUnderPressure });
}
