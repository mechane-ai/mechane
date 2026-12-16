import { AllocationPhase } from '@mechane/sandbox-store';
import { InstalledToolDelivery, InstalledToolReceipt, InstalledToolRecovery } from '@mechane/sandbox-wire';
import type { SandboxOwner } from '@mechane/sandbox-wire';
import { Option, Schema } from 'effect';
import { nextInstalledToolReceipt, reconcileInstalledTool } from '../checkpoints/installed-tool-checkpoint.ts';
import type { sandboxCalls } from '../sandbox-calls.ts';
import type { WorkspaceProviderStepInput } from '../types.ts';
import { requireReceiptAllocation } from './inspect-managed-workspace.ts';
import type { InspectionEnvironment } from './machine-settings.ts';

type Owner = { readonly owner: typeof SandboxOwner.Encoded };
export type ReceiptRecovery = Owner & typeof InstalledToolRecovery.Encoded;
export type ReceiptDelivery = Owner & typeof InstalledToolDelivery.Encoded;

type ReceiptContext = {
  readonly storage: DurableObjectStorage;
  readonly environment: InspectionEnvironment;
  readonly calls: ReturnType<typeof sandboxCalls>;
  // Opening a mutable store must wait for the existing allocation and provider checks.
  readonly open: () => Pick<WorkspaceProviderStepInput, 'store' | 'workspace'>;
};

export function installedToolReceipts({ storage, environment, calls, open }: ReceiptContext) {
  return {
    async recover(input: ReceiptRecovery): Promise<typeof InstalledToolReceipt.Encoded | null> {
      const { generation, workId } = Schema.decodeUnknownSync(InstalledToolRecovery)(input);
      const receipt = await calls.run({
        run: async () => {
          const phases = [AllocationPhase.Released];

          await requireReceiptAllocation({ owner: input.owner, storage, environment, generation, phases });

          const { store, workspace } = open();

          return await nextInstalledToolReceipt({ store, workspace, workId });
        },
      });

      const encode = Schema.encodeSync(InstalledToolReceipt);

      return Option.getOrNull(Option.map(Option.fromNullOr(receipt), encode));
    },
    async reconcile(input: ReceiptDelivery): Promise<void> {
      const { generation, ...delivery } = Schema.decodeUnknownSync(InstalledToolDelivery)(input);

      await calls.run({
        run: async () => {
          const phases: Array<AllocationPhase> = [AllocationPhase.Active];

          if (delivery.isAccepted) {
            phases.push(AllocationPhase.Releasing, AllocationPhase.Released);
          }

          await requireReceiptAllocation({ owner: input.owner, storage, environment, generation, phases });

          const { store, workspace } = open();

          await reconcileInstalledTool({ store, workspace, ...delivery });
        },
      });
    },
  };
}
