import { TODOIST_PROGRAM_NAME } from '@mechane/protocol';
import { createHash } from 'node:crypto';
import { ProgramExecutionFailed } from '../programs/execution-failed.ts';
import type { ProgramService } from '../programs/service.ts';
import { readDecisions } from './program-decisions.ts';
import type { Changes } from './program-decisions.ts';

type Invocation = Pick<
  Parameters<ProgramService['invoke']>[0],
  'agentId' | 'sourceId' | 'batchId' | 'input' | 'validateOutput' | 'name'
>;
export type InvokeProgram = (request: Invocation) => Promise<unknown>;

export async function decideChanges({
  changes,
  agentId,
  sourceId,
  invoke,
}: {
  readonly changes: Changes;
  readonly agentId: string;
  readonly sourceId: string;
  readonly invoke: InvokeProgram;
}) {
  try {
    const ordered = changes.toSorted((left, right) => left.changeId.localeCompare(right.changeId));
    // Related records can change eligibility without changing the reviewed pair's ID.
    const batchId = createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
    const output = await invoke({
      agentId,
      sourceId,
      name: TODOIST_PROGRAM_NAME,
      batchId,
      input: { changes: ordered },
      validateOutput: (candidate) => readDecisions({ changes, output: candidate }) !== null,
    });

    return readDecisions({ changes, output });
  } catch (error) {
    if (error instanceof ProgramExecutionFailed) return null;
    throw error;
  }
}
