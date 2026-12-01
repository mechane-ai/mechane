import { MachineId, RecordId } from '@mechane/records';
import { decodeFirst } from '@mechane/store';
import type { RecordsInput, SqlCall } from '@mechane/store';
import { DateTime, Option, Schema } from 'effect';
import { browserRecords } from '../browser/browser-records.ts';
import { ExecutionStatus, MachineStatus } from '../constants.ts';
import { processRecords } from '../processes/process-records.ts';
import { LiveMachineRow, MachineIdRow } from '../schemas.ts';
import type { FailMachineInput, MachineTimeInput } from './types.ts';

const InteractiveMachineRow = Schema.Struct({ id: MachineId });
const InstalledGeneration = Schema.fromJsonString(Schema.OptionFromNullOr(RecordId));

const InstalledMachineRecovery = Schema.Struct({ generation: InstalledGeneration, isLost: Schema.Int });

type InstalledRecovery = { readonly generation: Option.Option<RecordId>; readonly isLost: boolean };
type RecoveryInput = Pick<MachineTimeInput, 'machineId'>;
type InstalledBaseline = RecoveryInput & { readonly generation: Option.Option<Option.Option<RecordId>> };

/** The sandbox's machines on its object's SQL storage. */
export function machineRecords({ sql }: RecordsInput) {
  return {
    liveMachine: (): Option.Option<LiveMachineRow> => liveMachine({ sql }),
    latestMachine: (): Option.Option<MachineIdRow> => latestMachine({ sql }),
    latestReadyMachine: (): Option.Option<MachineIdRow> => latestReadyMachine({ sql }),
    openMachine: (input: MachineTimeInput): void => openMachine({ sql, ...input }),
    readyMachine: (input: MachineTimeInput): void => readyMachine({ sql, ...input }),
    installedMachineRecovery: ({ machineId }: RecoveryInput): Option.Option<InstalledRecovery> => {
      const cursor = sql.exec(
        'SELECT installed_generation AS generation, installed_loss_confirmed AS isLost FROM machines WHERE id = ? AND installed_generation IS NOT NULL',
        machineId,
      );

      const recovery = decodeFirst({ cursor, schema: InstalledMachineRecovery });

      return Option.map(recovery, ({ generation, isLost }) => ({ generation, isLost: isLost === 1 }));
    },
    bindInstalledBaseline: ({ machineId, generation }: InstalledBaseline): void => {
      const encode = Schema.encodeSync(InstalledGeneration);
      const encoded = Option.map(generation, encode);
      const value = Option.getOrNull(encoded);

      sql.exec(
        'UPDATE machines SET installed_generation = ? WHERE id = ? AND status IN (?, ?)',
        value,
        machineId,
        MachineStatus.Starting,
        MachineStatus.Ready,
      );
    },
    confirmInstalledLoss: ({ machineId, now }: MachineTimeInput): void => {
      sql.exec(
        'UPDATE machines SET installed_loss_confirmed = 1 WHERE id = ? AND installed_generation IS NOT NULL',
        machineId,
      );
      loseMachine({ sql, machineId, now });
    },
    loseMachine: (input: MachineTimeInput): void => loseMachine({ sql, ...input }),
    failMachine: (input: FailMachineInput): void => failMachine({ sql, ...input }),
  };
}

/** A machine opens only when none is live, so at most one row is starting or ready. */
function liveMachine({ sql }: RecordsInput): Option.Option<LiveMachineRow> {
  const cursor = sql.exec(
    'SELECT id, status, started_at_ms FROM machines WHERE status IN (?, ?)',
    MachineStatus.Starting,
    MachineStatus.Ready,
  );

  return decodeFirst({ cursor, schema: LiveMachineRow });
}

/** Machines are opened one after another, so the highest row id is the last one opened. */
function latestMachine({ sql }: RecordsInput): Option.Option<MachineIdRow> {
  const cursor = sql.exec('SELECT id FROM machines ORDER BY rowid DESC LIMIT 1');

  return decodeFirst({ cursor, schema: MachineIdRow });
}

/** Failed allocation attempts never admit writers and cannot supersede an earlier machine's file-loss evidence. */
function latestReadyMachine({ sql }: RecordsInput): Option.Option<MachineIdRow> {
  const cursor = sql.exec('SELECT id FROM machines WHERE ready_at_ms IS NOT NULL ORDER BY rowid DESC LIMIT 1');

  return decodeFirst({ cursor, schema: MachineIdRow });
}

function openMachine({ sql, machineId, now }: SqlCall<MachineTimeInput>): void {
  sql.exec(
    'INSERT INTO machines (id, status, started_at_ms) VALUES (?, ?, ?)',
    machineId,
    MachineStatus.Starting,
    DateTime.toEpochMillis(now),
  );
}

function readyMachine({ sql, machineId, now }: SqlCall<MachineTimeInput>): void {
  sql.exec(
    'UPDATE machines SET status = ?, ready_at_ms = ? WHERE id = ? AND status = ?',
    MachineStatus.Ready,
    DateTime.toEpochMillis(now),
    machineId,
    MachineStatus.Starting,
  );
}

/** Ends a machine that ran: an execution it held without a receipt may have partly run, so it is uncertain. */
function loseMachine({ sql, machineId, now }: SqlCall<MachineTimeInput>): void {
  endMachine({ sql, machineId, now });
  sql.exec(
    'UPDATE executions SET status = ? WHERE machine_id = ? AND status = ?',
    ExecutionStatus.Uncertain,
    machineId,
    ExecutionStatus.Dispatched,
  );
}

/**
 * Ends a machine that never became ready. No execution reached it, so each one claimed by its startup deadline never
 * ran and is unavailable, while one claimed later stays pending for a new machine.
 */
function failMachine({ sql, machineId, startupDeadline, now }: SqlCall<FailMachineInput>): void {
  endMachine({ sql, machineId, now });
  sql.exec(
    'UPDATE executions SET status = ? WHERE status = ? AND claimed_at_ms <= ?',
    ExecutionStatus.Unavailable,
    ExecutionStatus.Pending,
    DateTime.toEpochMillis(startupDeadline),
  );
}

function endMachine({ sql, machineId, now }: SqlCall<MachineTimeInput>): void {
  const cursor = sql.exec('SELECT id FROM machines WHERE id = ?', machineId);
  const machine = decodeFirst({ cursor, schema: InteractiveMachineRow });

  if (Option.isSome(machine)) {
    const processes = processRecords({ sql });
    const browser = browserRecords({ sql });

    processes.loseMachineProcesses({ machineId: machine.value.id });
    browser.loseMachineBrowserCalls({ machineId: machine.value.id });
  }

  sql.exec(
    'UPDATE machines SET status = ?, ended_at_ms = ? WHERE id = ? AND status <> ?',
    MachineStatus.Ended,
    DateTime.toEpochMillis(now),
    machineId,
    MachineStatus.Ended,
  );
}
