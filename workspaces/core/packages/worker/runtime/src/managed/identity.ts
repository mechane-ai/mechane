export const managedActorUrl = 'https://mech.internal/managed-agents';

// An older session host must reject inspection before entering its ordinary admission and retirement paths.
export const managedInspectionUrl = 'https://mech.internal/managed-agents/inspection';

export function isInspection(method: string): boolean {
  return method === 'callDiagnostics' || method === 'delegateCallDiagnostic' || method === 'inspectHeldWork';
}
