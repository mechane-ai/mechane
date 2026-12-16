import type { StoreContext } from './context.ts';

type RevokePrincipalKeysInput = { readonly transaction: StoreContext; readonly principalId: string };

export async function revokePrincipalKeys({ transaction, principalId }: RevokePrincipalKeysInput): Promise<void> {
  await transaction.client.query(
    'UPDATE mechane.api_keys SET revoked_at=now() WHERE principal_id=$1 AND revoked_at IS NULL',
    [principalId],
  );
}
