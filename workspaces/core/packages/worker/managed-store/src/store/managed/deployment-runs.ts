import {
  decodePage,
  managedId,
  ManagedStoreError,
  pageSize,
  StoredText,
  StoredTimestamp,
} from '@mechane/authority-store';
import type { ManagedDocument, ManagedPageQuery, ManagedScope, StoreContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { isAutoPausingRunError } from './deployment-errors.ts';
import type { DeploymentRunError } from './deployment-errors.ts';
import { pageRows } from './vault-fields.ts';

const DeploymentRunRow = Schema.Struct({
  id: StoredText,
  deployment_id: StoredText,
  agent_id: StoredText,
  agent_version: Schema.Number,
  trigger_type: Schema.Literals(['schedule', 'manual']),
  scheduled_at: Schema.NullOr(StoredTimestamp),
  session_id: Schema.NullOr(StoredText),
  error: Schema.NullOr(Schema.Struct({ type: StoredText, message: StoredText })),
  created_at: StoredTimestamp,
});

type DeploymentRunRow = typeof DeploymentRunRow.Type;

export type DeploymentRunRecord = ManagedDocument & {
  readonly id: string;
  readonly type: 'deployment_run';
  readonly deployment_id: string;
  readonly agent: { readonly type: 'agent'; readonly id: string; readonly version: number };
  readonly trigger_context: { readonly type: 'manual' } | { readonly type: 'schedule'; readonly scheduled_at: string };
  readonly session_id: string | null;
  readonly error: { readonly type: string; readonly message: string } | null;
  readonly created_at: string;
};

type RecordRunBase = {
  readonly workspaceId: string;
  readonly deploymentId: string;
  readonly creatorId: string;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly triggerType: 'schedule' | 'manual';
  readonly scheduledAt?: string | null;
};

export type RecordDeploymentRunSuccess = RecordRunBase & { readonly sessionId: string };

export type RecordDeploymentRunFailure = RecordRunBase & { readonly error: DeploymentRunError };

export type DeploymentRunLookup = { readonly scope: ManagedScope; readonly id: string };

export type DeploymentRunQuery = ManagedPageQuery & {
  readonly deploymentId?: string;
  readonly hasError?: boolean;
  readonly triggerType?: 'schedule' | 'manual';
};

type DeploymentRunListInput = { readonly scope: ManagedScope; readonly query?: DeploymentRunQuery };

type InsertRunInput = RecordRunBase & { readonly sessionId: string | null; readonly errorJson: string | null };

function renderTriggerContext(row: DeploymentRunRow): DeploymentRunRecord['trigger_context'] {
  if (row.trigger_type === 'schedule' && row.scheduled_at !== null) {
    return { type: 'schedule', scheduled_at: row.scheduled_at };
  }

  return { type: 'manual' };
}

function renderDeploymentRun(row: DeploymentRunRow): DeploymentRunRecord {
  return {
    id: row.id,
    type: 'deployment_run',
    deployment_id: row.deployment_id,
    agent: { type: 'agent', id: row.agent_id, version: row.agent_version },
    trigger_context: renderTriggerContext(row),
    session_id: row.session_id,
    error: row.error,
    created_at: row.created_at,
  };
}

function resolvedScheduledAt(
  triggerType: 'schedule' | 'manual',
  scheduledAt: string | null | undefined,
): string | null {
  if (triggerType === 'schedule') {
    if (scheduledAt === undefined || scheduledAt === null) {
      throw new ManagedStoreError(HttpStatusCode.BadRequest, 'scheduled_at is required for scheduled deployment runs');
    }

    return scheduledAt;
  }

  return null;
}

async function readScheduledRun(
  context: StoreContext,
  target: { readonly workspaceId: string; readonly deploymentId: string; readonly scheduledAt: string },
): Promise<DeploymentRunRecord> {
  const existing = await context.client.query(
    `SELECT id,deployment_id,agent_id,agent_version,trigger_type,scheduled_at,session_id,error,created_at
       FROM mechane.managed_deployment_runs
      WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3`,
    [target.workspaceId, target.deploymentId, target.scheduledAt],
  );

  if (existing.rows.length === 0) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Deployment run not found');
  }

  return renderDeploymentRun(Schema.decodeUnknownSync(DeploymentRunRow)(existing.rows[0]));
}

async function insertDeploymentRun(
  transaction: StoreContext,
  input: InsertRunInput,
): Promise<{ readonly isInserted: boolean; readonly record: DeploymentRunRecord }> {
  const scheduledAt = resolvedScheduledAt(input.triggerType, input.scheduledAt);
  const id = managedId('drun');

  const inserted = await transaction.client.query(
    `INSERT INTO mechane.managed_deployment_runs
      (workspace_id,id,deployment_id,creator_id,agent_id,agent_version,trigger_type,scheduled_at,session_id,error)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
     ON CONFLICT (workspace_id,deployment_id,scheduled_at) WHERE scheduled_at IS NOT NULL DO NOTHING
     RETURNING id,deployment_id,agent_id,agent_version,trigger_type,scheduled_at,session_id,error,created_at`,
    [
      input.workspaceId,
      id,
      input.deploymentId,
      input.creatorId,
      input.agentId,
      input.agentVersion,
      input.triggerType,
      scheduledAt,
      input.sessionId,
      input.errorJson,
    ],
  );

  if (inserted.rows.length === 0 && scheduledAt !== null) {
    const existing = await readScheduledRun(transaction, {
      workspaceId: input.workspaceId,
      deploymentId: input.deploymentId,
      scheduledAt,
    });

    return { isInserted: false, record: existing };
  }

  return {
    isInserted: true,
    record: renderDeploymentRun(Schema.decodeUnknownSync(DeploymentRunRow)(inserted.rows[0])),
  };
}

export function createManagedDeploymentRunStore(context: StoreContext) {
  return {
    recordSuccess: (input: RecordDeploymentRunSuccess): Promise<DeploymentRunRecord> =>
      context.atomic(async (transaction) => {
        const result = await insertDeploymentRun(transaction, {
          ...input,
          sessionId: input.sessionId,
          errorJson: null,
        });

        if (result.isInserted && input.triggerType === 'schedule') {
          await transaction.client.query(
            'UPDATE mechane.managed_deployments SET last_run_at=now() WHERE workspace_id=$1 AND id=$2',
            [input.workspaceId, input.deploymentId],
          );
        }

        return result.record;
      }),

    recordFailure: (input: RecordDeploymentRunFailure): Promise<DeploymentRunRecord> =>
      context.atomic(async (transaction) => {
        const result = await insertDeploymentRun(transaction, {
          ...input,
          sessionId: null,
          errorJson: JSON.stringify({ type: input.error.type, message: input.error.message }),
        });

        if (result.isInserted && input.triggerType === 'schedule' && isAutoPausingRunError(input.error.type)) {
          await transaction.client.query(
            `UPDATE mechane.managed_deployments
                SET status='paused',
                    paused_reason=jsonb_build_object('type','error','error',jsonb_build_object('type',$3::text)),
                    updated_at=now()
              WHERE workspace_id=$1 AND id=$2 AND archived_at IS NULL`,
            [input.workspaceId, input.deploymentId, input.error.type],
          );
        }

        return result.record;
      }),

    async get({ scope, id }: DeploymentRunLookup): Promise<DeploymentRunRecord> {
      const result = await context.client.query(
        `SELECT id,deployment_id,agent_id,agent_version,trigger_type,scheduled_at,session_id,error,created_at
           FROM mechane.managed_deployment_runs
          WHERE workspace_id=$1 AND (creator_id=$2 OR $3::boolean) AND id=$4`,
        [scope.workspaceId, scope.principalId, scope.isAdmin, id],
      );

      if (result.rows.length === 0) {
        throw new ManagedStoreError(HttpStatusCode.NotFound, 'Deployment run not found');
      }

      return renderDeploymentRun(Schema.decodeUnknownSync(DeploymentRunRow)(result.rows[0]));
    },

    async list({ scope, query = {} }: DeploymentRunListInput) {
      const limit = pageSize(query);
      const cursor = decodePage(query.page);

      const result = await context.client.query(
        `SELECT id,deployment_id,agent_id,agent_version,trigger_type,scheduled_at,session_id,error,created_at
           FROM mechane.managed_deployment_runs
          WHERE workspace_id=$1 AND (creator_id=$2 OR $3::boolean)
            AND ($4::text IS NULL OR deployment_id=$4)
            AND ($5::boolean IS NULL OR CASE WHEN $5 THEN error IS NOT NULL ELSE session_id IS NOT NULL END)
            AND ($6::text IS NULL OR trigger_type=$6)
            AND ($7::timestamptz IS NULL OR created_at >= $7)
            AND ($8::timestamptz IS NULL OR created_at <= $8)
            AND ($9::timestamptz IS NULL OR created_at > $9)
            AND ($10::timestamptz IS NULL OR created_at < $10)
            AND ($11::timestamptz IS NULL OR (created_at,id) < ($11,$12::text))
          ORDER BY created_at DESC,id DESC
          LIMIT $13`,
        [
          scope.workspaceId,
          scope.principalId,
          scope.isAdmin,
          query.deploymentId ?? null,
          query.hasError ?? null,
          query.triggerType ?? null,
          query.createdAfter ?? null,
          query.createdBefore ?? null,
          query.createdAfterExclusive ?? null,
          query.createdBeforeExclusive ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          limit + 1,
        ],
      );

      const rows = Schema.decodeUnknownSync(Schema.Array(DeploymentRunRow))(result.rows);

      return pageRows(rows.map(renderDeploymentRun), limit);
    },
  };
}
