import { managedStableEventId } from './write.ts';

export function exoWakeEventKey(occurrenceId: string): string {
  return JSON.stringify(['exo-work-wake', occurrenceId]);
}

export async function exoWakeEventId(input: { readonly sessionId: string; readonly occurrenceId: string }) {
  return await managedStableEventId(input.sessionId, null, exoWakeEventKey(input.occurrenceId));
}
