/** The name the health operation answers with, so a caller can tell mechane from another server on the origin. */
export const SERVICE = 'mechane';

/** Public observers can check the scheduler without learning which workspaces are waiting. */
export const InstalledProgressStatus = {
  Ok: 'ok',
  SweepMissing: 'sweep_missing',
  StalledRunnable: 'stalled_runnable',
  RepairRequired: 'repair_required',
  Unknown: 'unknown',
} as const;

export type InstalledProgressStatus = (typeof InstalledProgressStatus)[keyof typeof InstalledProgressStatus];
