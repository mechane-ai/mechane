import type { ControlStore } from '@mechane/control-store';
import type { DispatchRecoveryRequest } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import type { SessionNamespace } from '../../actor/identity.ts';
import type { RuntimeConfiguration } from '../../config.ts';

type ExoWakeGrant = Awaited<ReturnType<ControlStore['managed']['exoWakes']['reserve']>>;

type ExoWakeDelivery = Pick<
  ExoWakeGrant,
  'scope' | 'sessionId' | 'grantId' | 'credentialRevision' | 'commandDigest' | 'isSkill'
> & { readonly occurrenceId: string; readonly runId: string };

type IsRecoveryIssuerInput = Pick<DispatchRecoveryRequest, 'trustedIssuer'> & { readonly workspaceId: WorkspaceId };

export type ConfigurationOperationsInput = {
  readonly sessions: SessionNamespace;
  readonly isRecoveryIssuer: (input: IsRecoveryIssuerInput) => boolean;
  readonly deliverExoWake: (target: ExoWakeDelivery) => Promise<boolean>;
  readonly deliverRoutine: (workspaceId: string, routineId: string, occurrenceId: string) => Promise<void>;
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly isInstallationAdministrator: (principalId: string) => Promise<boolean>;
};
