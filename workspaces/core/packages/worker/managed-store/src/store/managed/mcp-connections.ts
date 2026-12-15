import { decryptCredential, encryptCredential, StoredText } from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext } from '@mechane/authority-store';
import type { Redacted } from 'effect';
import { Schema } from 'effect';
import { createHash, randomUUID } from 'node:crypto';

type Owner = { readonly scope: Pick<ManagedScope, 'workspaceId' | 'principalId'> };
type Filter = Owner & { readonly serverId?: string };
type Target = Owner & { readonly serverId: string };
type Binding = Target & { readonly binding: string };
type Grant = Binding & { readonly revision: string };
type Callback = Owner & { readonly sessionId: string; readonly state: string };
type Secret = { readonly secret: Redacted.Redacted };
type Disconnect = Target & { readonly revision?: string };

const Connection = Schema.Struct({ serverId: StoredText, binding: StoredText });
const Sealed = Schema.Struct({
  revision: StoredText,
  envelope: Schema.Struct({ keyVersion: StoredText, nonce: StoredText, ciphertext: StoredText }),
});
const Pending = Schema.Struct({ ...Connection.fields, ...Sealed.fields });
const Revocable = Schema.Struct({ ...Sealed.fields, binding: StoredText, active: Schema.Literal(true) });

function digestState(state: string) {
  return createHash('sha256').update(state).digest('hex');
}

function identity({ scope, serverId, binding, revision }: Grant, callback?: Callback) {
  const reference = JSON.stringify([
    scope.principalId,
    serverId,
    binding,
    revision,
    callback?.sessionId,
    callback?.state,
  ]);

  return { workspaceId: scope.workspaceId, purpose: 'mechane.private-mcp.v1', reference };
}

export function createMcpConnectionStore({ client }: StoreContext, keyring: CredentialKeyring) {
  async function begin(input: Binding & Callback & Secret) {
    const { scope, serverId, binding, sessionId, state, secret } = input;
    const revision = randomUUID();
    const record = identity({ scope, serverId, binding, revision }, input);
    const envelope = await encryptCredential(record, keyring, secret);
    const hash = digestState(state);

    await client.query(`DELETE FROM mechane.mcp_connections WHERE revision IN (
      SELECT revision FROM mechane.mcp_connections WHERE expires_at<=clock_timestamp()
      ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);

    const result = await client.query(
      `
      INSERT INTO mechane.mcp_connections
        (workspace_id,principal_id,server_id,binding,revision,envelope,state_hash,session_hash,expires_at)
      SELECT workspace_id,principal_id,$3,$4,$5,$6,$7,$8,clock_timestamp()+interval '10 minutes'
      FROM mechane.memberships WHERE workspace_id=$1 AND principal_id=$2 AND role='owner' FOR SHARE
      ON CONFLICT (workspace_id,principal_id,server_id) DO UPDATE SET
        binding=excluded.binding,revision=excluded.revision,envelope=excluded.envelope,
        state_hash=excluded.state_hash,session_hash=excluded.session_hash,expires_at=excluded.expires_at
        WHERE mcp_connections.expires_at IS NOT NULL`,
      [scope.workspaceId, scope.principalId, serverId, binding, revision, envelope, hash, sessionId],
    );

    return result.rowCount === 1;
  }

  async function consume(input: Callback) {
    const { scope, state, sessionId } = input;
    const hash = digestState(state);
    const result = await client.query(
      `
      WITH pending AS (
        SELECT revision,envelope FROM mechane.mcp_connections
        WHERE workspace_id=$1 AND principal_id=$2 AND session_hash=$3 AND state_hash=$4
          AND expires_at>clock_timestamp() FOR UPDATE
      )
      UPDATE mechane.mcp_connections c SET state_hash=NULL,session_hash=NULL,envelope=NULL
      FROM pending WHERE c.revision=pending.revision
      RETURNING c.server_id AS "serverId",c.binding,c.revision,pending.envelope`,
      [scope.workspaceId, scope.principalId, sessionId, hash],
    );

    if (result.rowCount !== 1) {
      return null;
    }

    const { serverId, binding, revision, envelope } = Schema.decodeUnknownSync(Pending)(result.rows[0]);
    const record = identity({ scope, serverId, binding, revision }, input);
    const secret = await decryptCredential(record, keyring, envelope);

    return { serverId, binding, revision, secret };
  }

  async function save({ scope, serverId, binding, revision, secret }: Grant & Secret) {
    const nextRevision = randomUUID();
    const record = identity({ scope, serverId, binding, revision: nextRevision });
    const envelope = await encryptCredential(record, keyring, secret);
    const result = await client.query(
      `
      UPDATE mechane.mcp_connections SET revision=$5,envelope=$6,expires_at=NULL
      WHERE workspace_id=$1 AND principal_id=$2 AND server_id=$3 AND binding=$4
        AND revision=$7 AND envelope IS NULL AND expires_at>clock_timestamp()`,
      [scope.workspaceId, scope.principalId, serverId, binding, nextRevision, envelope, revision],
    );

    return result.rowCount === 1;
  }

  async function readGrant({ scope, serverId, binding }: Binding) {
    const result = await client.query(
      `
      SELECT revision,envelope FROM mechane.mcp_connections
      WHERE workspace_id=$1 AND principal_id=$2 AND server_id=$3 AND binding=$4 AND expires_at IS NULL`,
      [scope.workspaceId, scope.principalId, serverId, binding],
    );

    if (result.rowCount !== 1) {
      return null;
    }

    const { revision, envelope } = Schema.decodeUnknownSync(Sealed)(result.rows[0]);
    const record = identity({ scope, serverId, binding, revision });
    const secret = await decryptCredential(record, keyring, envelope);

    return { revision, secret };
  }

  async function claimRefresh({ scope, serverId, binding, revision }: Grant) {
    const nextRevision = randomUUID();
    const result = await client.query(
      `
      UPDATE mechane.mcp_connections SET revision=$6,envelope=NULL,expires_at=clock_timestamp()+interval '2 minutes'
      WHERE workspace_id=$1 AND principal_id=$2 AND server_id=$3 AND binding=$4
        AND revision=$5 AND expires_at IS NULL`,
      [scope.workspaceId, scope.principalId, serverId, binding, revision, nextRevision],
    );

    if (result.rowCount !== 1) {
      return null;
    }

    return nextRevision;
  }

  async function disconnect({ scope, serverId, revision }: Disconnect) {
    const result = await client.query(
      `
      DELETE FROM mechane.mcp_connections WHERE workspace_id=$1 AND principal_id=$2 AND server_id=$3
      AND ($4::uuid IS NULL OR revision=$4)
      RETURNING revision,binding,envelope,expires_at IS NULL AS active`,
      [scope.workspaceId, scope.principalId, serverId, revision ?? null],
    );

    const removed: unknown = result.rows[0];
    if (!Schema.is(Revocable)(removed)) return null;

    const record = identity({ scope, serverId, binding: removed.binding, revision: removed.revision });

    return { binding: removed.binding, readSecret: () => decryptCredential(record, keyring, removed.envelope) };
  }

  async function list({ scope, serverId }: Filter) {
    const result = await client.query(
      `
      SELECT server_id AS "serverId",binding FROM mechane.mcp_connections
      WHERE workspace_id=$1 AND principal_id=$2 AND expires_at IS NULL
        AND ($3::text IS NULL OR server_id=$3) ORDER BY server_id`,
      [scope.workspaceId, scope.principalId, serverId ?? null],
    );

    return Schema.decodeUnknownSync(Schema.Array(Connection))(result.rows);
  }

  return { begin, consume, save, readGrant, claimRefresh, disconnect, list };
}
