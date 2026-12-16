import type { SandboxStore } from '@mechane/sandbox-store';
import { SandboxAction, SandboxPhase } from '@mechane/sandbox-wire';
import { Option } from 'effect';

type MaintenanceActiveInput = { readonly store: Pick<SandboxStore, 'portableMaintenance'> };
const TERMINAL_PHASES: ReadonlySet<SandboxPhase> = new Set([SandboxPhase.Done, SandboxPhase.Failed]);

export function maintenanceActive({ store }: MaintenanceActiveInput): boolean {
  const maintenance = store.portableMaintenance();

  return Option.exists(maintenance, (job) => !TERMINAL_PHASES.has(job.phase));
}

export function retiringWorkspace({ store }: MaintenanceActiveInput): boolean {
  const maintenance = store.portableMaintenance();

  return Option.exists(maintenance, (job) => job.action === SandboxAction.Delete && job.phase === SandboxPhase.Retire);
}
