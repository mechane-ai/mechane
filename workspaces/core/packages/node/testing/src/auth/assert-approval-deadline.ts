import { DateTime, Duration } from 'effect';
import assert from 'node:assert/strict';

type Deadline = { readonly startedAt: DateTime.Utc; readonly expiresAt: DateTime.Utc };

export function assertDayLongApproval({ startedAt, expiresAt }: Deadline): void {
  const duration = Duration.days(1);
  const latest = DateTime.nowUnsafe();
  const earliestExpiry = DateTime.addDuration(startedAt, duration);
  const latestExpiry = DateTime.addDuration(latest, duration);

  assert.ok(DateTime.isGreaterThanOrEqualTo(expiresAt, earliestExpiry));
  assert.ok(DateTime.isLessThanOrEqualTo(expiresAt, latestExpiry));
}
