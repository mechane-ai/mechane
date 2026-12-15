import { createCredentialStore } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, RequestInvalid } from '@mechane/protocol';
import type { ExecutionAccess } from '@mechane/protocol';
import { Record } from 'effect';
import type { Redacted } from 'effect';
import { insertWakeGrant, lockIssuedGrant, lockWakeOwnerSession, renewWakeGrant } from './exo-wake-grant.ts';
import type { WakeOwnerTarget } from './exo-wake-grant.ts';
import { createExoWakeStore } from './exo-wakes.ts';
import { computeExecutionAccessDigest, createInstalledCommandAccess } from './installed-command-access.ts';

type Install = WakeOwnerTarget & {
  readonly managedAgentId: string;
  readonly grantId: string;
  readonly tokenHash: string;
  readonly previousTokenHash: string | null;
  readonly batchId: string;
  readonly isRenewal: boolean;
  readonly access: ExecutionAccess;
  readonly enrollment: Redacted.Redacted;
};

function enrollmentReference(input: Install): string {
  const command = input.access.restrictedCommand;

  if (command?.exoWakeGrantId !== input.grantId || command.sessionId !== input.sessionId) {
    throw new RequestInvalid({ reason: 'Choose a command for the approved exo wake.' });
  }

  const [reference, ...others] = Record.values(command.secrets);

  if (reference === undefined || others.length !== 0) {
    throw new RequestInvalid({ reason: 'The exo import requires its own enrollment key.' });
  }

  return reference;
}

async function installAccess(context: StoreContext, keyring: CredentialKeyring, input: Install) {
  const { workspaceId, principalId, managedAgentId, access, enrollment, isRenewal } = input;
  const reference = enrollmentReference(input);

  await createCredentialStore(context, keyring).configureCredential({
    workspaceId,
    principalId,
    reference,
    value: enrollment,
    isCreateOnly: !isRenewal,
  });

  await createInstalledCommandAccess(context, keyring).set({
    scope: { workspaceId, principalId, isAdmin: false },
    agentId: managedAgentId,
    granteePrincipalId: principalId,
    replaceGrantId: isRenewal ? input.grantId : null,
    access,
  });
}

async function prepareGrant(context: StoreContext, input: Install): Promise<boolean> {
  const { workspaceId, sessionId, principalId, grantId, tokenHash, previousTokenHash, isRenewal } = input;
  const grant = {
    workspaceId,
    sessionId,
    principalId,
    grantId,
    tokenHash,
    grantDays: EXO_WAKE_LONG_GRANT_DAYS,
  } as const;
  const current = await lockIssuedGrant(context, grant);

  if (current?.token_hash === tokenHash) {
    return false;
  }

  if (current === undefined && !isRenewal && previousTokenHash === null) {
    await insertWakeGrant(context, grant);

    return true;
  }

  if (!isRenewal || current === undefined || current.token_hash !== previousTokenHash) {
    throw new RequestConflict({ reason: 'The approved exo wake grant changed or was revoked.' });
  }

  await renewWakeGrant(context, { ...grant, requestId: input.batchId, revision: current.revision });

  return true;
}

export function createExoImportStore(context: StoreContext, keyring: CredentialKeyring) {
  return {
    install: (input: Install) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        if (session.agent_id !== input.managedAgentId || session.creator_id !== input.principalId) {
          throw new RequestConflict({ reason: 'The exo import session no longer matches its owner and agent.' });
        }

        // A fresh grant must never be visible as an unpinned conversational wake.
        if (await prepareGrant(transaction, input)) {
          await installAccess(transaction, keyring, input);
        }

        const installed = await createExoWakeStore(transaction).inspect(input);
        const commandDigest = computeExecutionAccessDigest(input.access);

        if (installed.grant_id !== input.grantId || installed.command_digest !== commandDigest) {
          throw new RequestConflict({ reason: 'The installed command differs from the approved exo import.' });
        }

        return { commandDigest, expiresAt: installed.expires_at };
      }),
  };
}
