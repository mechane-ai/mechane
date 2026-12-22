import { catalog, KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import { Schema } from 'effect';
import type { ManagedRequest } from '../managed/types.ts';
import type { ExoImportKeys } from '../settings/server.ts';
import { installImport } from './install.ts';
import { approvePairing, publicPairing, reviewPairing } from './pairing.ts';
import { publicReview, reviewImports } from './review.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'workspaceFiles'> & {
  readonly keys: ExoImportKeys | null;
};
type Ticket = { readonly workspaceId: string; readonly ticket: string };
type ReviewRequest = { readonly caller: AuthCaller; readonly input: Ticket };
type IdentifyInput = ReviewRequest & { readonly services: Services };

const GithubIdentity = Schema.Struct({
  provider: Schema.Literal('github'),
  subject: Schema.String.check(Schema.isPattern(/^[1-9][0-9]*$/u)),
});
const isGithubIdentity = Schema.is(GithubIdentity);

async function identify({ services, caller, input }: IdentifyInput) {
  if (caller.authKind !== 'session') {
    throw new KeyUnrecognized({});
  }

  const { principalId, sessionId } = caller;
  const { keys, store } = services;
  const identities = await store.auth.principalIdentities({ principalId });
  const identity = identities.find(isGithubIdentity);

  if (keys === null || identity === undefined) {
    throw new RequestConflict({ reason: 'The exo connection requires a registered installation and GitHub identity' });
  }

  const client = { ticket: input.ticket, workspaceId: input.workspaceId, ownerGithubId: identity.subject, keys };

  return { client, principalId, sessionId };
}

export function createExoImportOperations(services: Services) {
  const { exoImports } = services.store.managed;

  async function review({ caller, input }: ReviewRequest) {
    const owner = await identify({ services, caller, input });

    return await reviewImports({ ...owner, reviewUpdate: exoImports.reviewUpdate });
  }

  return {
    ...pairingOperations(services),
    reviewExoImports: validatedOperation({
      operation: catalog.reviewExoImports,
      run: async ({ caller, input }) => {
        const manifest = await review({ caller, input });

        return publicReview(manifest);
      },
    }),
    installExoImport: validatedOperation({
      operation: catalog.installExoImport,
      run: async ({ caller, input }) => {
        const manifest = await review({ caller, input });

        return await installImport({ ...input, review: manifest, services });
      },
    }),
  };
}

function pairingOperations(services: Services) {
  const { exoWakes } = services.store.managed;

  async function pairing({ caller, input }: ReviewRequest) {
    const owner = await identify({ services, caller, input });

    return await reviewPairing({ ...owner, targets: exoWakes.targets });
  }

  return {
    reviewExoPairing: validatedOperation({
      operation: catalog.reviewExoPairing,
      run: async ({ caller, input }) => {
        const reviewed = await pairing({ caller, input });

        return publicPairing(reviewed);
      },
    }),
    approveExoPairing: validatedOperation({
      operation: catalog.approveExoPairing,
      run: async ({ caller, input }) => {
        const reviewed = await pairing({ caller, input });

        return await approvePairing({
          review: reviewed,
          sessionId: input.sessionId,
          digest: input.digest,
          pair: exoWakes.pair,
        });
      },
    }),
  };
}
