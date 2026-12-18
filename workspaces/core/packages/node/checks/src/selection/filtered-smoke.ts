import { CHILD_TIMEOUT, InputUnreadable, WORKSPACE_FOLDER } from '@mechane/checks-kernel';
import type { InheritedInput } from '@mechane/checks-kernel';
import { finishedProcess } from '@mechane/program';
import { Array, Effect, Schema } from 'effect';
import { join } from 'node:path';
import { CheckTask, SMOKE_TASK_PREFIX } from './constants.ts';

type SmokeArguments = { readonly selectedTask: string; readonly args: ReadonlyArray<string> };
type FilteredSmokeInput = InheritedInput & { readonly selectedTask: string; readonly command: ReadonlyArray<string> };

const SMOKE = join(WORKSPACE_FOLDER, 'packages/node/smoke/src/main.ts');
const Families = Schema.fromJsonString(Schema.NonEmptyArray(Schema.NonEmptyString));

export function smokeArguments({ selectedTask, args }: SmokeArguments): ReadonlyArray<string> {
  if (selectedTask === CheckTask.Smoke) {
    return [SMOKE, ...args];
  }

  const family = selectedTask.slice(SMOKE_TASK_PREFIX.length);

  return [SMOKE, '--family', family, ...args];
}

/** Let the runner resolve names, guarantee fragments and shards. A filtered run never earns a full receipt. */
export const filteredSmokeTasks = Effect.fn('filteredSmokeTasks')(function* ({
  selectedTask,
  command,
  inherited,
}: FilteredSmokeInput): Effect.fn.Return<ReadonlyArray<string>, InputUnreadable> {
  if (selectedTask !== CheckTask.Smoke && !selectedTask.startsWith(SMOKE_TASK_PREFIX)) {
    return yield* new InputUnreadable({ path: selectedTask, reason: 'only smoke accepts scenario filters' });
  }

  const options = Array.takeWhile(command, (argument) => argument !== '--');

  if (options.includes('--catalog-summary') || options.includes('--list-families')) {
    return [];
  }

  const { stdout } = yield* finishedProcess({
    command: 'node',
    args: [SMOKE, '--list-families', ...command.slice(1)],
    environment: inherited,
    timeout: CHILD_TIMEOUT,
  }).pipe(Effect.mapError(({ command: path, reason }) => new InputUnreadable({ path, reason })));

  const families = yield* Schema.decodeUnknownEffect(Families)(stdout).pipe(
    Effect.mapError(() => new InputUnreadable({ path: selectedTask, reason: 'expected selected smoke families' })),
  );
  const tasks = families.map((family) => SMOKE_TASK_PREFIX + family);

  if (selectedTask !== CheckTask.Smoke && tasks.some((task) => task !== selectedTask)) {
    return yield* new InputUnreadable({ path: selectedTask, reason: 'the filter selected another smoke family' });
  }

  return tasks;
});
