import { createAgentPolicyOperations } from './agent-policy.ts';
import { createCredentialOperations } from './credentials.ts';
import { createDispatchOperations } from './dispatch.ts';
import { createExecutionOperations } from './execution.ts';
import { createExoWakeOperations } from './exo-wakes.ts';
import { createHeldWorkOperations } from './held-work.ts';
import { createRoutineOperations } from './routines.ts';
import type { ConfigurationOperationsInput } from './types.ts';
import { createWorkspaceOperations } from './workspaces.ts';

export function createConfigurationOperations(input: ConfigurationOperationsInput) {
  return {
    ...createAgentPolicyOperations(input),
    ...createRoutineOperations(input),
    ...createExoWakeOperations(input),
    ...createWorkspaceOperations(input),
    ...createDispatchOperations(input),
    ...createHeldWorkOperations(input),
    ...createCredentialOperations(input),
    ...createExecutionOperations(input),
  };
}
