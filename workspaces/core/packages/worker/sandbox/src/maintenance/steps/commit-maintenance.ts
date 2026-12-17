import { SandboxAction, SandboxPhase, SandboxRestoreResult, StartupPhase } from '@mechane/sandbox-wire';
import { DateTime, Option } from 'effect';
import { canAdmitMachine, expireLateStartup } from '../../machines/machine-admission.ts';
import { maintenanceValue } from '../maintenance-value.ts';
import { refusePortableMaintenance } from '../refuse-portable-maintenance.ts';
import type { PortableStepInput } from '../types.ts';
import { requireWorkspaceRestore } from '../workspace-restore-fence.ts';

export async function commitMaintenance({ store, provider, job }: PortableStepInput): Promise<void> {
  const machineId = maintenanceValue({ value: job.target, field: 'target' });

  await expireLateStartup({ store, provider, machineId });

  const now = DateTime.nowUnsafe();

  store.atomic({
    run: () => {
      const current = store.portableMaintenance();

      if (!Option.contains(current, job)) {
        return;
      }

      if (Option.isNone(job.source) || !canAdmitMachine({ store, machineId, head: job.source, now })) {
        return refusePortableMaintenance({ reason: 'the restored machine is no longer eligible for admission' });
      }

      if (job.action === SandboxAction.Restore) {
        const original = requireWorkspaceRestore({ store, job });
        const result = SandboxRestoreResult.cases.Restored.make({
          operationId: job.id,
          machineId,
          generation: original.source.generation,
        });

        store.clearRestoredRecovery(original.request);
        store.finishWorkspaceRestore({ operationId: job.id, result });
      }

      store.advanceStartup({ machineId, phase: StartupPhase.Ready, now });
      store.readyMachine({ machineId, now });
      store.savePortableMaintenance({ ...job, phase: SandboxPhase.Done });
    },
  });
}
