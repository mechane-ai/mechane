import { ManagedStoreError, StoredChecksum, StoredText } from '@mechane/authority-store';
import type { ManagedDocument, StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { sessionMutationIntent } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { createHash } from 'node:crypto';

export type MutationKind = 'update' | 'archive' | 'delete' | 'cancel-held';
type ReadMutationReceiptInput = WorkspaceActor & {
  readonly context: StoreContext;
  readonly sessionId: string;
  readonly mutationId: string;
  readonly kind: MutationKind;
  readonly changes: ManagedDocument;
};

const StoredReceipt = Schema.Struct({
  body: StoredText,
  fingerprint: Schema.NullOr(StoredChecksum),
  result: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
});

export async function readMutationReceipt({
  context,
  workspaceId,
  sessionId,
  mutationId,
  principalId,
  kind,
  changes,
}: ReadMutationReceiptInput) {
  const intent = sessionMutationIntent({ mutation: { kind, changes } });
  const found = await context.client.query(
    `SELECT $5::jsonb::text AS body,fingerprint,CASE WHEN principal_id=$4 THEN result END AS result
       FROM (SELECT $1::uuid AS workspace_id,$2::text AS session_id,$3::text AS mutation_id) request
       LEFT JOIN mechane.managed_session_mutations USING (workspace_id,session_id,mutation_id)`,
    [workspaceId, sessionId, mutationId, principalId, JSON.stringify(intent)],
  );

  const receipt = Schema.decodeUnknownSync(StoredReceipt)(found.rows[0]);
  const fingerprint = createHash('sha256').update(receipt.body).digest('hex');

  if (receipt.fingerprint !== null && (receipt.result === null || receipt.fingerprint !== fingerprint)) {
    throw new ManagedStoreError(HttpStatusCode.Conflict, 'Session mutation changed across retries');
  }

  return { fingerprint, document: receipt.result };
}
