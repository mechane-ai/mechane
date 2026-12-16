import { wireStruct } from '@mechane/records';
import { Option, Schema } from 'effect';
import { CheckpointFailureClass } from './checkpoint-failure.ts';

const Measurement = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** Guest diagnostics cross the installation boundary without filesystem paths or process output. */
export const GuestWorkspaceFailure = wireStruct({
  fields: {
    failureClass: Schema.Literals([
      CheckpointFailureClass.Permission,
      CheckpointFailureClass.Unreadable,
      CheckpointFailureClass.StagingDisk,
      CheckpointFailureClass.TarLimit,
      CheckpointFailureClass.GzipLimit,
      CheckpointFailureClass.WriterFreeze,
      CheckpointFailureClass.GenerationConflict,
      CheckpointFailureClass.GuestRefusal,
      CheckpointFailureClass.Timeout,
    ]),
    bytes: Schema.optionalKey(Measurement),
    limitBytes: Schema.optionalKey(Measurement),
    guestElapsedMs: Schema.optionalKey(Measurement),
  },
});

export type GuestWorkspaceFailure = typeof GuestWorkspaceFailure.Type;

const LEGACY_FAILURES: ReadonlyArray<readonly [RegExp, GuestWorkspaceFailure['failureClass']]> = [
  [/\b(EACCES|EPERM|Permission denied|Operation not permitted)\b/u, CheckpointFailureClass.Permission],
  [
    /\b(ENOSPC|EDQUOT|No space left on device|Disk quota exceeded|Read-only file system)\b/u,
    CheckpointFailureClass.StagingDisk,
  ],
  [/\b(Cannot (?:open|read|stat)|Read error|File removed before we read it)\b/iu, CheckpointFailureClass.Unreadable],
  [/^workspace processes did not pause before checkpoint$/u, CheckpointFailureClass.WriterFreeze],
  [
    /^(?:another workspace generation owns the guest fence|workspace generation (?:was released|already names another operation))$/u,
    CheckpointFailureClass.GenerationConflict,
  ],
  [
    /^(?:workspace (?:archive|inventory) exceeded its deadline|file checkpoint exceeded its deadline|TimeoutError:)/u,
    CheckpointFailureClass.Timeout,
  ],
  [/^workspace checkpoint has no lease$/u, CheckpointFailureClass.GuestRefusal],
];

const LIMIT =
  /^workspace (uncompressed tar stream|compressed gzip archive) reached (\d+) bytes, exceeding its (\d+) byte limit/u;
type DiagnosticInput = { readonly reason: string };

/** Live older guests and retained receipts can contain tar diagnostics. Classification never authorizes a retry. */
export function classifyGuestFailure({ reason }: DiagnosticInput): Option.Option<GuestWorkspaceFailure> {
  const match = Option.fromNullishOr(LIMIT.exec(reason));

  if (Option.isSome(match)) {
    const [, representation, observed, maximum] = match.value;
    const bytes = Number(observed);
    const limitBytes = Number(maximum);
    const failureClass: GuestWorkspaceFailure['failureClass'] = (() => {
      if (representation === 'uncompressed tar stream') {
        return CheckpointFailureClass.TarLimit;
      }

      return CheckpointFailureClass.GzipLimit;
    })();

    if (!Schema.is(Measurement)(bytes) || !Schema.is(Measurement)(limitBytes)) {
      return Option.none();
    }

    return Option.some({ failureClass, bytes, limitBytes });
  }

  for (const [pattern, failureClass] of LEGACY_FAILURES) {
    if (pattern.test(reason)) {
      return Option.some({ failureClass });
    }
  }

  return Option.none();
}
