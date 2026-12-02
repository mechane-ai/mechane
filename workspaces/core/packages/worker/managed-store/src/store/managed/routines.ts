import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid } from '@mechane/protocol';
import { createRoutineSchedule } from './routine-schedule.ts';
import { findSession } from './session-records.ts';

type Target = WorkspaceActor & { readonly routineId: string };

type Creation = Target & {
  readonly sessionId: string;
  readonly name: string;
  readonly instructions: string;
  readonly intervalMinutes: number;
};

const maxPageRows = 100;

type Row = {
  readonly workspace_id: string;
  readonly routine_id: string;
  readonly session_id: string;
  readonly agent_id: string;
  readonly creator_id: string;
  readonly name: string;
  readonly instructions: string;
  readonly interval_minutes: number;
  readonly is_paused: boolean;
  readonly next_due_at: string | null;
  readonly last_occurrence_id: string | null;
  readonly last_delivered_at: string | null;
};

function missing() {
  return new RequestInvalid({ reason: 'Routine unavailable in this workspace' });
}

async function scope(context: StoreContext, input: WorkspaceActor) {
  const authority = await lockWorkspaceAuthority({ ...input, context, isOwnerRequired: false });

  return { workspaceId: input.workspaceId, principalId: input.principalId, isAdmin: authority.role === 'owner' };
}

async function read(context: StoreContext, input: Target) {
  const actor = await scope(context, input);

  const result = await context.client.query<Row>(
    `SELECT r.*,r.paused AS is_paused FROM mechane.managed_routines r JOIN mechane.managed_sessions s
    ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id) WHERE r.workspace_id=$1 AND r.routine_id=$2
    AND ($3 OR s.creator_id=$4) FOR UPDATE OF r`,
    [input.workspaceId, input.routineId, actor.isAdmin, input.principalId],
  );

  const row = result.rows[0];

  if (row === undefined) {
    throw missing();
  }

  return row;
}

export function createRoutineStore(context: StoreContext) {
  return {
    schedule: createRoutineSchedule(context),
    list: (input: WorkspaceActor & { readonly agentId?: string | undefined; readonly afterId?: string | undefined }) =>
      context.atomic(async (transaction) => {
        const caller = await scope(transaction, input);

        const { rows } = await transaction.client.query<Row>(
          `SELECT r.*,r.paused AS is_paused FROM mechane.managed_routines r JOIN mechane.managed_sessions s
        ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id) WHERE r.workspace_id=$1 AND ($2 OR s.creator_id=$3)
        AND ($4::text IS NULL OR r.agent_id=$4) AND ($5::uuid IS NULL OR r.routine_id>$5) ORDER BY r.routine_id LIMIT 101`,
          [input.workspaceId, caller.isAdmin, input.principalId, input.agentId ?? null, input.afterId ?? null],
        );

        const items = rows.slice(0, maxPageRows);

        if (rows.length > maxPageRows) {
          return { items, next_cursor: items.at(-1)?.routine_id ?? null };
        }

        return { items, next_cursor: null };
      }),
    show: (input: Target) => context.atomic((transaction) => read(transaction, input)),
    create: (input: Creation) =>
      context.atomic(async (transaction) => {
        const actor = await scope(transaction, input);
        const session = await findSession(transaction, { id: input.sessionId, scope: actor }, true);

        if (session === undefined || session.archived_at !== null || session.status === 'terminated') {
          throw new RequestInvalid({ reason: 'Choose a live managed session' });
        }

        await transaction.client.query(
          `INSERT INTO mechane.managed_routines(workspace_id,routine_id,session_id,agent_id,creator_id,name,instructions,interval_minutes,next_due_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+make_interval(mins=>$8)) ON CONFLICT DO NOTHING`,
          [
            input.workspaceId,
            input.routineId,
            session.id,
            session.agent_id,
            input.principalId,
            input.name,
            input.instructions,
            input.intervalMinutes,
          ],
        );

        const row = await read(transaction, input);

        const sameTarget = row.session_id === session.id && row.creator_id === input.principalId;
        const samePrompt = row.name === input.name && row.instructions === input.instructions;

        if (!sameTarget || !samePrompt || row.interval_minutes !== input.intervalMinutes) {
          throw new RequestConflict({ reason: 'Routine ID already identifies different instructions' });
        }

        return row;
      }),
    setPaused: (input: Target & { readonly isPaused: boolean }) =>
      context.atomic(async (transaction) => {
        const row = await read(transaction, input);

        if (row.is_paused === input.isPaused) {
          return row;
        }

        if (input.isPaused) {
          await transaction.client.query(
            "UPDATE mechane.managed_routine_occurrences SET state='cancelled' WHERE workspace_id=$1 AND routine_id=$2 AND state='pending'",
            [input.workspaceId, input.routineId],
          );
        }

        const result = await transaction.client.query<Row>(
          `UPDATE mechane.managed_routines SET paused=$3,next_due_at=CASE WHEN $3 THEN NULL ELSE now()+make_interval(mins=>interval_minutes) END WHERE workspace_id=$1 AND routine_id=$2 RETURNING *,paused AS is_paused`,
          [input.workspaceId, input.routineId, input.isPaused],
        );

        return result.rows[0];
      }),
    run: (input: Target & { readonly occurrenceId: string }) =>
      context.atomic(async (transaction) => {
        const row = await read(transaction, input);
        const key = [input.workspaceId, input.routineId, input.occurrenceId];

        const known = await transaction.client.query(
          'SELECT occurrence_id FROM mechane.managed_routine_occurrences WHERE workspace_id=$1 AND routine_id=$2 AND occurrence_id=$3',
          key,
        );

        if (known.rows.length > 0) {
          return row;
        }

        const inserted = await transaction.client.query(
          "INSERT INTO mechane.managed_routine_occurrences(workspace_id,routine_id,occurrence_id,manual,state) VALUES($1,$2,$3,true,'pending') ON CONFLICT DO NOTHING RETURNING occurrence_id",
          key,
        );

        if (inserted.rows.length === 0) {
          throw new RequestConflict({ reason: 'This routine already has a pending occurrence' });
        }

        const result = await transaction.client.query<Row>(
          'UPDATE mechane.managed_routines SET last_occurrence_id=$3 WHERE workspace_id=$1 AND routine_id=$2 RETURNING *,paused AS is_paused',
          key,
        );

        return result.rows[0];
      }),
  };
}
