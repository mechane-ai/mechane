import type { InstalledSession } from '@mechane/control-store';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import { installedComputerServicePath, InstalledWorkspaceInspection } from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';

type Reservation = { readonly state: string; readonly generation: number; readonly provider: PluggableSandboxProvider };
type Read = {
  readonly computer: InstalledSession;
  readonly configuration: RuntimeConfiguration;
  readonly request: Request;
  readonly headers: Headers;
};

const INSPECTION_TIMEOUT_MS = 10_000;
const decodeInspection = Schema.decodeUnknownResult(Schema.fromJsonString(InstalledWorkspaceInspection), {
  onExcessProperty: 'error',
});

export async function readInstalledInspection({ configuration, computer, request, headers }: Read) {
  if (!hasInstalledWorkspaceService(configuration.sandbox)) {
    return null;
  }

  const path = installedComputerServicePath({ ...computer, resource: 'workspace/inspection' });
  const destination = new URL(path, configuration.sandbox.origin);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(INSPECTION_TIMEOUT_MS)]);

  try {
    const response = await fetch(destination, { headers, signal, redirect: 'manual' });

    if (!response.ok) {
      await response.body?.cancel();

      return null;
    }

    const result = decodeInspection(await response.text());

    return Result.isSuccess(result) ? result.success : null;
  } catch (failure) {
    // A missing owner or an interrupted observation still permits a read of the allocation and calls.
    if (failure instanceof TypeError || (failure instanceof DOMException && failure.name === 'TimeoutError')) {
      return null;
    }

    throw failure;
  }
}

export function eligibleRepair(allocation: Reservation | null, report: InstalledWorkspaceObservation) {
  if (
    allocation?.state !== 'releasing' ||
    !hasInstalledWorkspaceService(allocation) ||
    report.generation !== allocation.generation
  ) {
    return Option.none();
  }

  if (report.presence !== 'present' || report.hasActiveWork || report.isCheckpointing) {
    return Option.none();
  }

  return Option.filter(
    report.repair,
    (target) =>
      target.generation === allocation.generation &&
      Option.contains(report.machineId, target.machineId) &&
      Option.contains(report.failedGeneration, target.recoveryGeneration) &&
      Option.getOrNull(report.committedGeneration) === Option.getOrNull(target.committedGeneration),
  );
}
