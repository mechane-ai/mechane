import type { LiveMachineRow } from '@mechane/sandbox-store';
import { DateTime, Duration, Option } from 'effect';
import { advanceToIdleExecution } from '../executions/advance-to-idle-execution.ts';
import type { WorkspaceProviderStepInput } from '../types.ts';
import { advanceWorkspace } from '../workspace/advance-workspace.ts';
import { hasUncheckpointedMachineLoss } from '../workspace/has-uncheckpointed-machine-loss.ts';
import { resumeIdleWorkspace } from '../workspace/resume-idle-workspace.ts';
import { observeMachine } from './observe-machine.ts';
import { readyWorkspaceMachine } from './ready-workspace-machine.ts';

type InteractiveMachineInput = WorkspaceProviderStepInput & { readonly canOpenInstalledMachine: boolean };

const INTERACTIVE_WAIT = Duration.seconds(1);

export async function readyInteractiveMachine({
  store,
  provider,
  workspace,
}: WorkspaceProviderStepInput): Promise<Option.Option<LiveMachineRow>> {
  return await prepareInteractiveMachine({ store, provider, workspace, canOpenInstalledMachine: false });
}

/** Interactive starts share restoration and foreground command checkpoints with ordinary commands. */
export async function prepareInteractiveMachine({
  store,
  provider,
  workspace,
  canOpenInstalledMachine,
}: InteractiveMachineInput): Promise<Option.Option<LiveMachineRow>> {
  const input = { store, provider, workspace };

  const recovery = store.workspace().recovery;

  if (Option.isSome(recovery)) {
    await resumeIdleWorkspace(input);
  }

  if (!(await advanceWorkspace({ ...input, shouldAdmitCommand: true }))) {
    return Option.none();
  }

  await observeMachine(input);

  const capacity = store.capacity();
  const installed = Option.exists(capacity, ({ owner }) => owner.isInstalled === true);

  const live = store.liveMachine();
  const requiresExisting = !canOpenInstalledMachine && Option.isNone(live);

  if (installed && (requiresExisting || hasUncheckpointedMachineLoss({ store }))) {
    return Option.none();
  }

  const now = DateTime.nowUnsafe();
  const deadline = DateTime.addDuration(now, INTERACTIVE_WAIT);

  if (!(await advanceToIdleExecution({ ...input, deadline }))) {
    return Option.none();
  }

  return await readyWorkspaceMachine({ ...input, deadline });
}
