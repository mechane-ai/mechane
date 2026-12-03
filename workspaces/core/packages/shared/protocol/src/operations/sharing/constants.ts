export const SharingClient = {
  Id: 'exo',
  ChallengeMethod: 'S256',
  GrantType: 'authorization_code',
  TokenType: 'Bearer',
} as const;

/** The consent screen offers fixed durations in days. */
export const SharingGrantDays = { Default: 30, OneYear: 365, Maximum: 1095 } as const;

export const AutomationType = { Routine: 'routine', Deployment: 'deployment' } as const;
export const AutomationStatus = { Active: 'active', Paused: 'paused' } as const;
export const SessionMode = { Fresh: 'fresh_session', Same: 'same_session' } as const;
export const RunTrigger = { Manual: 'manual', Schedule: 'schedule' } as const;

export const ReceiptStatus = {
  Pending: 'pending',
  Admitted: 'admitted',
  Cancelled: 'cancelled',
  Failed: 'failed',
} as const;
