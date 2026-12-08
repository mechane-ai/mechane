import { lockWorkspaceAuthority, StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { KeyUnrecognized, SharingDurationDays } from '@mechane/protocol';
import { Duration, Schema } from 'effect';
import { canShareSelection, lockGrantWorkspace, sharingNotFound } from './sharing-scope.ts';
import type { Selection, SharingIdentityPolicy } from './sharing-scope.ts';

type ClientBinding = { readonly clientId: string; readonly redirectUri: string; readonly exoWorkspaceId: string };
type RequestKey = { readonly requestHash: string };
type StartRequest = RequestKey & ClientBinding & { readonly state: string; readonly codeChallenge: string };
type CallerPolicy = { readonly identityPolicy: SharingIdentityPolicy };

type Approval = RequestKey &
  WorkspaceActor &
  Selection &
  CallerPolicy & { readonly codeHash: string; readonly durationDays: number };

type Exchange = ClientBinding &
  CallerPolicy & { readonly codeHash: string; readonly codeChallenge: string; readonly tokenHash: string };

const RequestPreview = Schema.Struct({
  client_id: StoredText,
  redirect_uri: StoredText,
  exo_workspace_id: StoredText,
  expires_at: StoredTimestamp,
});

const RequestDeadline = Schema.Struct({ expires_at: StoredTimestamp });

const Callback = Schema.Struct({ redirectUri: StoredText, state: StoredText });

const ApprovedGrant = Schema.Struct({
  grantId: StoredText,
  principalId: StoredText,
  workspaceId: StoredText,
  agentId: StoredText,
  routineIds: Schema.Array(StoredText),
  deploymentIds: Schema.Array(StoredText),
  durationDays: SharingDurationDays,
});

export function createSharingAuthorizations(context: StoreContext) {
  return {
    async startRequest(input: StartRequest) {
      return await context.atomic(async (transaction) => {
        await transaction.client.query(
          'DELETE FROM mechane.sharing_requests WHERE request_hash IN (SELECT request_hash FROM mechane.sharing_requests WHERE expires_at<=now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)',
        );
        await transaction.client.query(
          'DELETE FROM mechane.sharing_grants WHERE grant_id IN (SELECT grant_id FROM mechane.sharing_grants WHERE expires_at<=now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)',
        );

        const started = await transaction.client.query(
          `INSERT INTO mechane.sharing_requests(request_hash,client_id,redirect_uri,exo_workspace_id,state,code_challenge)
           VALUES($1,$2,$3,$4,$5,$6) RETURNING expires_at`,
          [
            input.requestHash,
            input.clientId,
            input.redirectUri,
            input.exoWorkspaceId,
            input.state,
            input.codeChallenge,
          ],
        );

        return Schema.decodeUnknownSync(RequestDeadline)(started.rows[0]);
      });
    },
    async previewRequest({ requestHash }: RequestKey) {
      const result = await context.client.query(
        `SELECT client_id,redirect_uri,exo_workspace_id,expires_at FROM mechane.sharing_requests
         WHERE request_hash=$1 AND expires_at>clock_timestamp()`,
        [requestHash],
      );

      if (result.rows.length === 0) {
        throw sharingNotFound();
      }

      return Schema.decodeUnknownSync(RequestPreview)(result.rows[0]);
    },
    authorize: (input: Approval) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        if (!(await canShareSelection(transaction, input))) {
          throw sharingNotFound();
        }

        const result = await transaction.client.query(
          `WITH request AS (
          DELETE FROM mechane.sharing_requests WHERE request_hash=$1 AND expires_at>clock_timestamp() RETURNING *
        ), grant_record AS (
          INSERT INTO mechane.sharing_grants(workspace_id,principal_id,agent_id,client_id,redirect_uri,exo_workspace_id,
            routine_ids,deployment_ids,expires_at,code_hash,code_challenge,duration_days)
          SELECT $2,$3,$4,client_id,redirect_uri,exo_workspace_id,$5,$6,clock_timestamp()+interval '5 minutes',$7,code_challenge,$8
          FROM request RETURNING grant_id
        ) SELECT redirect_uri AS "redirectUri",state FROM request CROSS JOIN grant_record`,
          [
            input.requestHash,
            input.workspaceId,
            input.principalId,
            input.agentId,
            input.routineIds,
            input.deploymentIds,
            input.codeHash,
            input.durationDays,
          ],
        );

        if (result.rows.length === 0) {
          throw sharingNotFound();
        }

        return Schema.decodeUnknownSync(Callback)(result.rows[0]);
      }),
    exchange: (input: Exchange) =>
      context.atomic(async (transaction) => {
        await lockGrantWorkspace(transaction, { codeHash: input.codeHash });

        const result = await transaction.client.query(
          `SELECT g.grant_id AS "grantId",g.workspace_id AS "workspaceId",g.agent_id AS "agentId",
          g.principal_id AS "principalId",g.routine_ids AS "routineIds",g.deployment_ids AS "deploymentIds",g.duration_days AS "durationDays" FROM mechane.sharing_grants g
         JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.principal_id)
         WHERE g.code_hash=$1 AND g.code_challenge=$2 AND g.client_id=$3 AND g.redirect_uri=$4
         AND g.exo_workspace_id=$5 AND g.expires_at>clock_timestamp() AND m.role='owner' FOR UPDATE OF g FOR SHARE OF m`,
          [input.codeHash, input.codeChallenge, input.clientId, input.redirectUri, input.exoWorkspaceId],
        );

        if (result.rows.length === 0) {
          throw new KeyUnrecognized();
        }

        const grant = Schema.decodeUnknownSync(ApprovedGrant)(result.rows[0]);

        if (!(await canShareSelection(transaction, { ...grant, identityPolicy: input.identityPolicy }))) {
          throw new KeyUnrecognized();
        }

        const lifetime = Duration.days(grant.durationDays);
        const tokenLifetimeSeconds = Duration.toSeconds(lifetime);

        const issued = await transaction.client.query(
          `UPDATE mechane.sharing_grants SET token_hash=$2,code_challenge=NULL,code_hash=NULL,
         expires_at=clock_timestamp()+make_interval(secs=>$3) WHERE grant_id=$1 AND expires_at>clock_timestamp() RETURNING grant_id`,
          [grant.grantId, input.tokenHash, tokenLifetimeSeconds],
        );

        if (issued.rows.length === 0) {
          throw new KeyUnrecognized();
        }

        return { grantId: grant.grantId, expiresIn: tokenLifetimeSeconds };
      }),
  };
}
