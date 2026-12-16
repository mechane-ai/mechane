import type { InstalledCallDiagnostic } from '@mechane/protocol';
import { Option } from 'effect';

type ThreadDemand = Pick<InstalledCallDiagnostic, 'needsComputer'>;

export function sessionWorkerDemand(calls: ReadonlyArray<ThreadDemand>): 'waiting' | 'idle' | 'unknown' {
  if (calls.some((call) => Option.getOrNull(call.needsComputer) === true)) {
    return 'waiting';
  }

  if (calls.length === 0 || calls.some((call) => Option.isNone(call.needsComputer))) {
    return 'unknown';
  }

  return 'idle';
}
