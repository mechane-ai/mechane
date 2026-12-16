import { Deferred, Duration, Effect } from 'effect';
import type { ArchiveProcess } from './types.ts';

const CLOSE_GRACE = Duration.seconds(1);

/** An abandoned differential can still have the cursor open when the compressor stops reading. */
export const stopArchive = Effect.fn('stopArchive')(function* ({
  child,
  exited,
}: ArchiveProcess): Effect.fn.Return<void> {
  if (Deferred.isDoneUnsafe(exited)) {
    return;
  }

  child.kill('SIGKILL');

  yield* Deferred.await(exited).pipe(
    Effect.catchTags({ WorkspaceFailed: () => Effect.void }),
    Effect.timeoutOption(CLOSE_GRACE),
  );
});
