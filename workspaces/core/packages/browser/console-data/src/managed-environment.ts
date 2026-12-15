import type { ManagedClient } from './managed-reads.ts';

type EnvironmentInput = { readonly name: string; readonly isInstalled: boolean };
type EnvironmentDependencies = {
  readonly client: ManagedClient;
  readonly signal: AbortSignal;
  readonly refresh: () => Promise<void>;
};

export function createEnvironmentCommand({ client, signal, refresh }: EnvironmentDependencies) {
  return async ({ name, isInstalled }: EnvironmentInput) => {
    // Omitted runtime settings inherit the installation's network and tool defaults.
    const config = {
      type: 'self_hosted',
      ...(isInstalled && {
        runtime: {
          mode: 'installed',
          additional_tools: [],
          networking: { web_access: 'packages', additional_hosts: [] },
        },
      }),
    } as const;

    const environment = await client.beta.environments.create({ name, config }, { signal });

    void Promise.allSettled([refresh()]);

    return { id: environment.id, name: environment.name, updatedAt: environment.updated_at };
  };
}
