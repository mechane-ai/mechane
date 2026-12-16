import { Bytes } from '@mechane/records';
import type { RecordId } from '@mechane/records';
import { CheckpointFailureClass, classifyGuestFailure, OUTPUT_TAIL_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { Deferred, Effect, Option, Result } from 'effect';
import type { ChildProcess } from 'node:child_process';
import { WorkspaceFailed } from '../errors.ts';
import { outputTail } from '../executions/output-tail.ts';
import { archiveFileFailure } from './archive-file-failure.ts';
import type { ArchiveProcess } from './types.ts';

type ObserveArchiveProcessInput = ArchiveProcess & {
  readonly generation: RecordId;
  readonly resume: (answer: Effect.Effect<ArchiveProcess, WorkspaceFailed>) => void;
};

type ArchiveOutcomeInput = {
  readonly generation: RecordId;
  /** Absent when the process ended from a signal instead of an exit status. */
  readonly code: ChildProcess['exitCode'];
  readonly output: ReturnType<typeof outputTail>;
};

/** Observes startup and completion immediately, retaining only the bounded diagnostic tail. */
export function observeArchiveProcess({ generation, child, exited, resume }: ObserveArchiveProcessInput): void {
  const limit = Bytes.make(OUTPUT_TAIL_BYTES);
  const output = outputTail({ limit });

  const refused: (error: Error) => void = (error) => {
    const failure = new WorkspaceFailed(archiveFileFailure({ generation, cause: error }));

    resume(failure);
  };

  const started: () => void = () => {
    const ready = Result.succeed({ child, exited });
    const answer = Effect.fromResult(ready);

    resume(answer);
  };

  const closed: (code: ChildProcess['exitCode']) => void = (code) => {
    const completed = archiveOutcome({ generation, code, output });

    Deferred.doneUnsafe(exited, completed);
  };

  child.stderr.on('data', (chunk: Buffer) => output.push({ chunk }));
  child.once('spawn', started);
  child.once('error', refused);
  child.once('close', closed);
}

/** GNU tar reports filesystem errors through stderr and can include private names. */
const archiveOutcome = Effect.fn('archiveOutcome')(function* ({
  generation,
  code,
  output,
}: ArchiveOutcomeInput): Effect.fn.Return<void, WorkspaceFailed> {
  if (code === 0) {
    return;
  }

  const { text } = output.output();
  const classified = classifyGuestFailure({ reason: text });
  const evidence = Option.getOrElse(classified, () => ({ failureClass: CheckpointFailureClass.GuestRefusal }));

  return yield* new WorkspaceFailed({
    generation,
    step: WorkspaceStep.Archive,
    reason: evidence.failureClass,
    evidence,
  });
});
