import { createAgentPolicyOperations } from './agent-policy.ts';
import { createCredentialOperations } from './credentials.ts';
import { createExecutionOperations } from './execution.ts';
import { createRoutineOperations } from './routines.ts';
import type { ConfigurationOperationsInput } from './types.ts';
import { createWorkspaceOperations } from './workspaces.ts';

export function createConfigurationOperations(input: ConfigurationOperationsInput) {
  return {
    ...createAgentPolicyOperations(input),
    ...createRoutineOperations(input),
    ...createWorkspaceOperations(input),
    ...createCredentialOperations(input),
    ...createExecutionOperations(input),
  };
}
