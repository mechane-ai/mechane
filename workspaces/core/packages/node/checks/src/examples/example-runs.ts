import { AUTOMATION_FILE, workflowFindings } from '@mechane/owned-rules';
import { runFindings } from './run-findings.ts';
import type { ExampleRun } from './types.ts';

/**
 * How each owned rule that one small tree shows decides on an example's tree, by the rule's name. Each run makes the
 * decision the rule's check makes on the workspace, from the same functions, over the example's files in memory.
 */
export const EXAMPLE_RUNS: Readonly<Record<string, ExampleRun>> = {
  workflows: ({ files }) =>
    runFindings({
      findings: files.filter(({ path }) => AUTOMATION_FILE.test(path)).flatMap((file) => workflowFindings(file)),
    }),
};
