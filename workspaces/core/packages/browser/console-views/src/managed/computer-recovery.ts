import type { AlertSpec } from '@mechane-ai/elements/layout';
import type { ConsoleSessionComputer, ConsoleSessionRepairReceipt } from '@mechane/protocol';
import { Option } from 'effect';

type RepairId = typeof ConsoleSessionRepairReceipt.Type.operationId;

export type ComputerReport = {
  readonly computer: ConsoleSessionComputer;
  readonly receipt?: typeof ConsoleSessionRepairReceipt.Type;
  readonly uncertainId?: RepairId;
  readonly isStorageUnavailable?: boolean;
  readonly proposal?: { readonly retryId?: RepairId };
};

function warning(title: string, message: string): AlertSpec {
  return { tone: 'warning', title, message };
}

export function nextStep(report: ComputerReport): AlertSpec | null {
  const { computer, receipt } = report;

  if (report.uncertainId !== undefined) {
    return warning(
      'Repair unconfirmed',
      report.proposal !== undefined
        ? 'The receipt is missing. Retry only this operation.'
        : 'Keep the original operation ID. Check its receipt with the installation operator.',
    );
  }

  if (receipt?.status === 'pending') {
    return { tone: 'neutral', title: 'Repair in progress', message: 'Wait for the repair receipt.' };
  }

  const inspection = Option.getOrUndefined(Option.flatMap(computer.diagnostics, (owner) => owner.inspection));
  if (inspection !== undefined && inspection.generation !== Option.getOrNull(computer.generation)) {
    return warning(
      'Allocation mismatch',
      'The observations describe another generation. Ask the installation operator to verify the original guest.',
    );
  }

  if (Option.getOrNull(computer.allocation) !== 'releasing' && computer.status !== 'recovery_required') {
    return null;
  }

  if (Option.isNone(computer.diagnostics)) {
    return warning('Release pending', 'Ask a workspace owner to check the original computer.');
  }

  if (inspection === undefined || inspection.presence === 'unknown') {
    return warning(
      'Original guest unverified',
      'Preserve the reservation. Ask the installation operator to verify the original provider and machine.',
    );
  }

  if (inspection.presence === 'absent') {
    return warning('Guest absent', 'Reconcile the last committed files and outstanding results before resuming work.');
  }

  if (inspection.hasActiveWork || inspection.isCheckpointing) {
    return { tone: 'neutral', title: 'Work or a save is active', message: 'Wait for the computer to become idle.' };
  }

  return recoveryAction(report, Option.getOrNull(inspection.stopAction));
}

function recoveryAction(report: ComputerReport, action: string | null): AlertSpec {
  if (report.isStorageUnavailable === true) {
    return warning('Repair identity unavailable', 'Check tab storage before requesting a repair.');
  }

  if (report.proposal !== undefined) {
    const title = report.receipt?.status === 'failed' ? 'Repair failed' : 'Workspace repair required';

    return warning(title, 'Correct the save failure and confirm writers are idle before requesting a recovery save.');
  }

  if (action === 'repair_workspace') {
    return warning(
      'Repair blocked',
      'Keep the guest. Ask the installation operator to verify the machine and file generations.',
    );
  }

  if (action === 'retry_stop') {
    return warning('Stop retry required', 'Check the original stop with the installation operator before retrying.');
  }

  return {
    tone: 'neutral',
    title: report.receipt?.status === 'committed' ? 'Repair saved · release pending' : 'Release pending',
    message: 'Wait for the final frozen save, confirmed guest absence and release of this allocation.',
  };
}
