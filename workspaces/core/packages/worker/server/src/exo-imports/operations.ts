import { catalog, KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import type { ManagedRequest } from '../managed/types.ts';
import type { ExoImportKeys } from '../settings/server.ts';
import { installImport } from './install.ts';
import { publicReview, reviewImports } from './review.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'workspaceFiles'> & {
  readonly keys: ExoImportKeys | null;
};
type Ticket = { readonly workspaceId: string; readonly ticket: string };

export function createExoImportOperations(services: Services) {
  async function review(caller: AuthCaller, { workspaceId, ticket }: Ticket) {
    if (caller.authKind !== 'session') {
      throw new KeyUnrecognized({});
    }

    const { principalId, sessionId } = caller;
    const { keys, store } = services;
    const identities = await store.auth.principalIdentities({ principalId });
    const identity = identities.find((record) => record.provider === 'github');

    if (keys === null || identity === undefined || !/^[1-9][0-9]*$/u.test(identity.subject)) {
      throw new RequestConflict({
        reason: 'The exo connection requires a registered installation and GitHub identity',
      });
    }

    const client = { ticket, workspaceId, ownerGithubId: identity.subject, keys };

    return await reviewImports({ client, principalId, sessionId, reviewUpdate: store.managed.exoImports.reviewUpdate });
  }

  return {
    reviewExoImports: validatedOperation({
      operation: catalog.reviewExoImports,
      run: async ({ caller, input }) => {
        const manifest = await review(caller, input);

        return publicReview(manifest);
      },
    }),
    installExoImport: validatedOperation({
      operation: catalog.installExoImport,
      run: async ({ caller, input }) => {
        const manifest = await review(caller, input);

        return await installImport({ ...input, review: manifest, services });
      },
    }),
  };
}
