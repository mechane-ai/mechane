import type { ControlStore } from '@mechane/control-store';
import type { RuntimeConfiguration } from '../../config.ts';

type ExoWakeGrant = Awaited<ReturnType<ControlStore['managed']['exoWakes']['reserve']>>;

type ExoWakeDelivery = Pick<
  ExoWakeGrant,
  'scope' | 'sessionId' | 'grantId' | 'credentialRevision' | 'commandDigest'
> & { readonly occurrenceId: string; readonly runId: string };

export type ConfigurationOperationsInput = {
  readonly deliverExoWake: (target: ExoWakeDelivery) => Promise<boolean>;
  readonly deliverRoutine: (workspaceId: string, routineId: string, occurrenceId: string) => Promise<void>;
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly isInstallationAdministrator: (principalId: string) => Promise<boolean>;
};
