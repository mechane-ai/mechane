import type { StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, RequestConflict } from '@mechane/protocol';

type LoginLock = { readonly context: StoreContext; readonly keyId: string; readonly principalId: string };
type LoginRow = { readonly expires_at: string };

export async function lockWakeApprovalLogin({ context, keyId, principalId }: LoginLock): Promise<string> {
  const login = await context.client.query<LoginRow>(
    `SELECT expires_at::text FROM mechane.api_keys WHERE id=$1 AND principal_id=$2 AND purpose='login'
     AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR SHARE`,
    [keyId, principalId],
  );

  const row = login.rows[0];

  if (row === undefined) {
    throw new KeyUnrecognized({});
  }

  return row.expires_at;
}

type PendingWindow = { readonly approvalExpiresAt: string; readonly loginExpiresAt: string };

export function verifyWakeApprovalLoginWindow({ approvalExpiresAt, loginExpiresAt }: PendingWindow): void {
  if (Date.parse(loginExpiresAt) < Date.parse(approvalExpiresAt)) {
    throw new RequestConflict({ reason: 'Sign in again before opening an approval request' });
  }
}
