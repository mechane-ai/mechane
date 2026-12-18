import { createCredentialStore } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, RequestInvalid } from '@mechane/protocol';
import type { CredentialValue, ExecutionAccess } from '@mechane/protocol';
import { Record } from 'effect';
import { retireUpdate, reviewUpdate } from './exo-import-update.ts';
import type { ImportUpdate } from './exo-import-update.ts';
import { installSkill, resolveSkill } from './exo-skill-access.ts';
import type { SkillInstallation } from './exo-skill-access.ts';
import { insertWakeGrant, lockIssuedGrant, lockWakeOwnerSession, renewWakeGrant } from './exo-wake-grant.ts';
import type { WakeOwnerTarget } from './exo-wake-grant.ts';
import { createExoWakeStore } from './exo-wakes.ts';
import { computeExecutionAccessDigest, createInstalledCommandAccess } from './installed-command-access.ts';

type Approval = WakeOwnerTarget & {
  readonly managedAgentId: string;
  readonly grantId: string;
  readonly tokenHash: string;
  readonly previousTokenHash: string | null;
  readonly batchId: string;
  readonly isRenewal: boolean;
  readonly update?: ImportUpdate;
  readonly enrollment: CredentialValue;
  readonly garminKey: CredentialValue | undefined;
};

type Direct = Approval & { readonly access: ExecutionAccess };
type Install = Direct | (Approval & { readonly skill: SkillInstallation });

function importReferences(input: Direct) {
  const command = input.access.restrictedCommand;

  if (command?.exoWakeGrantId !== input.grantId || command.sessionId !== input.sessionId) {
    throw new RequestInvalid({ reason: 'Choose a command for the approved exo wake.' });
  }

  const { EXO_ENROLLMENT_KEY: enrollment, GARMIN_PERSONAL_KEY: garmin, ...others } = command.secrets;

  if (enrollment === undefined || enrollment === garmin || Record.keys(others).length !== 0) {
    throw new RequestInvalid({ reason: 'The exo import requires its own enrollment key.' });
  }

  const isGarmin = input.access.variables['EXO_SOURCE_KIND'] === 'protected-stream';
  const needsKey = isGarmin && !input.isRenewal;

  if (isGarmin !== (garmin !== undefined) || needsKey !== (input.garminKey !== undefined)) {
    throw new RequestInvalid({ reason: 'Use a Garmin Personal key only for a new Garmin import.' });
  }

  return { enrollment, garmin };
}

async function installAccess(context: StoreContext, keyring: CredentialKeyring, input: Direct) {
  const { workspaceId, principalId, managedAgentId, access, enrollment, garminKey, isRenewal } = input;
  const references = importReferences(input);
  const credentials = createCredentialStore(context, keyring);

  await credentials.configureCredential({
    workspaceId,
    principalId,
    reference: references.enrollment,
    value: enrollment,
    isCreateOnly: !isRenewal,
  });

  if (references.garmin !== undefined && garminKey !== undefined) {
    await credentials.configureCredential({
      workspaceId,
      principalId,
      reference: references.garmin,
      value: garminKey,
      isCreateOnly: true,
    });
  }

  await createInstalledCommandAccess(context, keyring).set({
    scope: { workspaceId, principalId, isAdmin: false },
    agentId: managedAgentId,
    granteePrincipalId: principalId,
    replaceGrantId: isRenewal ? input.grantId : null,
    access,
  });
}

async function prepareGrant(
  context: StoreContext,
  { keyring, input }: { readonly keyring: CredentialKeyring; readonly input: Install },
) {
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
    return null;
  }

  if (current === undefined && !isRenewal && previousTokenHash === null) {
    const garminKey = input.update
      ? await retireUpdate({
          store: { context, keyring },
          input: input.update,
          access: 'access' in input ? input.access : null,
        })
      : input.garminKey;
    await insertWakeGrant(context, grant);

    return { garminKey };
  }

  if (!isRenewal || current === undefined || current.token_hash !== previousTokenHash) {
    throw new RequestConflict({ reason: 'The approved exo wake grant changed or was revoked.' });
  }

  await renewWakeGrant(context, { ...grant, requestId: input.batchId, revision: current.revision });

  return { garminKey: input.garminKey };
}

export function createExoImportStore(context: StoreContext, keyring: CredentialKeyring) {
  return {
    reviewUpdate: (input: ImportUpdate) =>
      context.atomic(async (transaction) => await reviewUpdate({ store: { context: transaction, keyring }, input })),
    skillForWake: (target: {
      readonly workspaceId: string;
      readonly sessionId: string;
      readonly grantId: string;
      readonly credentialRevision: string;
    }) => resolveSkill({ context, keyring, target }),
    install: (input: Install) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        if (session.agent_id !== input.managedAgentId || session.creator_id !== input.principalId) {
          throw new RequestConflict({ reason: 'The exo import session no longer matches its owner and agent.' });
        }

        // The wake and the exact authority it admits become visible together.
        const change = await prepareGrant(transaction, { input, keyring });
        if (change) {
          if ('skill' in input) {
            if (change.garminKey !== undefined)
              throw new RequestInvalid({ reason: 'A skill cannot receive a provider key.' });
            await installSkill({ context: transaction, keyring, input: { ...input, ...input.skill } });
          } else {
            await installAccess(transaction, keyring, { ...input, ...change });
          }
        }

        const installed = await createExoWakeStore(transaction).inspect(input);
        const commandDigest = 'skill' in input ? null : computeExecutionAccessDigest(input.access);

        if (installed.grant_id !== input.grantId || installed.command_digest !== commandDigest) {
          throw new RequestConflict({ reason: 'The installed command differs from the approved exo import.' });
        }

        return { commandDigest, expiresAt: installed.expires_at };
      }),
  };
}
