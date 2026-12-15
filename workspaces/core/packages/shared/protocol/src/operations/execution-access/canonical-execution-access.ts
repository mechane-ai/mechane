import { Order, Record } from 'effect';
import type { ExecutionAccess } from './schemas.ts';

type Entries = Readonly<Record<string, string>>;

function sortedRecord(entries: Entries): Entries {
  const ordered = Record.toEntries(entries).toSorted(([left], [right]) => Order.String(left, right));

  return Record.fromEntries(ordered);
}

function restrictedCommandForDigest({ restrictedCommand }: ExecutionAccess): ExecutionAccess['restrictedCommand'] {
  if (restrictedCommand === undefined) {
    return undefined;
  }

  const { sessionId, script, secrets, exoWakeGrantId } = restrictedCommand;
  const sorted = { sessionId, script, secrets: sortedRecord(secrets) };

  if (exoWakeGrantId === undefined) {
    return sorted;
  }

  return { ...sorted, exoWakeGrantId };
}

/** Key order is part of the existing SHA-256 pin on every installed direct wake. */
export function canonicalExecutionAccess(access: ExecutionAccess): string {
  return JSON.stringify({
    restrictedCommand: restrictedCommandForDigest(access),
    secrets: sortedRecord(access.secrets),
    variables: sortedRecord(access.variables),
  });
}
