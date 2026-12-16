import { openDatabase } from '@mechane/store';
import { browserRecords } from './browser/browser-records.ts';
import { capacityRecords } from './capacity/capacity-records.ts';
import { completionRecords } from './completions/completion-records.ts';
import { installedProcessCompletions } from './completions/installed-process-completions.ts';
import { evidenceRecords } from './evidence/evidence-records.ts';
import { executionRecords } from './executions/execution-records.ts';
import { interactiveRuns } from './interactive-runs.ts';
import { machineDrains } from './machines/machine-drains.ts';
import { machineRecords } from './machines/machine-records.ts';
import { startupRecords } from './machines/startup-records.ts';
import { stopRecords } from './machines/stop-records.ts';
import { portableMaintenanceRecords } from './maintenance/portable-maintenance-records.ts';
import { MIGRATIONS } from './migrations.ts';
import { processRecords } from './processes/process-records.ts';
import { purgeInstalledSession } from './purge-installed-session.ts';
import type { SandboxStore, SandboxStoreInput } from './types.ts';
import { workspaceRecords } from './workspaces/workspace-records.ts';

/**
 * Opens a sandbox's database and applies, in one transaction, every migration its ledger does not record. A stored row
 * that fails to decode is a defect: only this store writes the database.
 */
export function openSandboxStore({ storage }: SandboxStoreInput): SandboxStore {
  const { sql } = storage;
  const database = openDatabase({ storage, migrations: MIGRATIONS });

  return {
    ...database,
    purgeInstalledSession: () => database.atomic({ run: () => purgeInstalledSession({ sql }) }),
    ...browserRecords({ sql }),
    ...capacityRecords({ sql }),
    ...completionRecords({ sql }),
    ...installedProcessCompletions({ sql }),
    ...evidenceRecords({ sql }),
    ...interactiveRuns({ sql }),
    ...machineDrains({ sql }),
    ...machineRecords({ sql }),
    ...startupRecords({ sql }),
    ...stopRecords({ sql }),
    ...portableMaintenanceRecords({ sql, atomic: database.atomic }),
    ...executionRecords({ sql }),
    ...processRecords({ sql }),
    ...workspaceRecords({ sql }),
  };
}

export type InstalledLedger = Pick<
  SandboxStore,
  | 'capacity'
  | 'workspace'
  | 'liveMachine'
  | 'latestMachine'
  | 'latestSandboxStop'
  | 'latestStartup'
  | 'latestStartupFailure'
  | 'latestExecutionTiming'
  | 'runningProcesses'
  | 'recentTerminalProcesses'
  | 'processesObservedAt'
  | 'portableMaintenance'
  | 'machineDrain'
  | 'installedMachineRecovery'
  | 'readFileCheckpoint'
  | 'fileCheckpointWork'
  | 'pendingRecoveryCheckpoint'
  | 'recoveryCheckpointResult'
  | 'latestRepair'
  | 'savedCalls'
>;

/** A private read can see an older or missing ledger. It must never bootstrap or upgrade it. */
export function readInstalledLedger({ storage }: SandboxStoreInput): InstalledLedger {
  const { sql } = storage;
  const maintenance = portableMaintenanceRecords({ sql, atomic: ({ run }) => storage.transactionSync(run) });

  return {
    ...capacityRecords({ sql }),
    ...workspaceRecords({ sql }),
    ...machineRecords({ sql }),
    ...machineDrains({ sql }),
    ...stopRecords({ sql }),
    ...startupRecords({ sql }),
    ...processRecords({ sql }),
    ...executionRecords({ sql }),
    ...maintenance,
  };
}
