import type { LocalStack } from '@mechane/stack';
import { createAccount } from '../auth/create-account.ts';
import { requireFixtures } from '../fixtures.ts';
import { createManagedContext } from '../managed-context.ts';

export async function createInstalledContext({ stack, name }: { readonly stack: LocalStack; readonly name: string }) {
  const { github } = requireFixtures(stack);
  const account = await createAccount({ stack, login: github.users.owner.login });
  return await createManagedContext({
    stack,
    name,
    account,
    environmentId: `env_${stack.bootstrapWorkspaceId.replaceAll('-', '')}`,
    agent: {
      tools: [{ type: 'agent_toolset_20260401', default_config: { permission_policy: { type: 'always_allow' } } }],
    },
  });
}
