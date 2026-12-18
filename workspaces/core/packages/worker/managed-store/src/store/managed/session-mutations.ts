import type { ManagedDocument, StoreContext } from '@mechane/authority-store';
import { cancelHeldWork } from './cancel-held-work.ts';
import type { BudgetModelValidator } from './session-create.ts';
import { archiveSession, deleteSession, updateSession } from './session-lifecycle.ts';
import { readMutationReceipt } from './session-mutation-receipt.ts';
import type { MutationKind } from './session-mutation-receipt.ts';
import type { SessionIdentity } from './session-records.ts';

export type MutationInput = SessionIdentity & {
  readonly kind: MutationKind;
  readonly mutationId: string;
  readonly changes?: ManagedDocument;
  readonly forwardMetadata: ReadonlyArray<string>;
  readonly validateBudgetModels?: BudgetModelValidator;
};

export async function applySessionMutation(transaction: StoreContext, input: MutationInput) {
  const { scope, id, mutationId, kind, changes = {} } = input;

  // A delete removes the row that would otherwise serialize receipt creation.
  await transaction.client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);

  const receipt = await readMutationReceipt({
    context: transaction,
    ...scope,
    sessionId: id,
    mutationId,
    kind,
    changes,
  });

  if (receipt.document !== null) {
    return { applied: false, document: receipt.document };
  }

  async function apply() {
    switch (kind) {
      case 'update':
        return await updateSession(transaction, { ...input, changes });
      case 'archive':
        return await archiveSession(transaction, input);
      case 'delete':
        return await deleteSession(transaction, input);
      case 'cancel-held':
        return await cancelHeldWork({ context: transaction, scope, id, changes });
    }
  }

  const document = await apply();

  if (kind === 'delete') {
    await transaction.client.query(
      'DELETE FROM mechane.managed_session_mutations WHERE workspace_id=$1 AND session_id=$2',
      [scope.workspaceId, id],
    );
  }

  await transaction.client.query(
    'INSERT INTO mechane.managed_session_mutations(workspace_id,session_id,mutation_id,principal_id,fingerprint,result) VALUES($1,$2,$3,$4,$5,$6)',
    [scope.workspaceId, id, mutationId, scope.principalId, receipt.fingerprint, JSON.stringify(document)],
  );

  return { applied: true, document };
}
