import type { ManagedScope, StoreContext } from '@mechane/authority-store';
import { RequestConflict } from '@mechane/protocol';

type Key = { readonly workspaceId: string; readonly routineId: string; readonly occurrenceId?: string | undefined };

type Due = {
  readonly session_id: string;
  readonly instructions: string;
  readonly creator_id: string;
  readonly role: 'owner' | 'member';
  readonly occurrence_id: string;
};

export type RoutineDelivery = {
  readonly scope: ManagedScope;
  readonly sessionId: string;
  readonly routineId: string;
  readonly occurrenceId: string;
  readonly instructions: string;
  readonly dispatchId: string;
};

type AdmissionTarget = {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly sessionId: string;
  readonly routineId: string;
  readonly occurrenceId: string;
  readonly dispatchId: string;
};

export function createRoutineSchedule(context: StoreContext) {
  return {
    // First commit a durable occurrence before attempting any cross-object effect.
    async reserve(maxRows: number) {
      await context.client.query(
        `WITH due AS (
        SELECT r.workspace_id,r.routine_id,r.next_due_at FROM mechane.managed_routines r
        JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
        JOIN mechane.workspaces w ON w.id=r.workspace_id
        JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(r.workspace_id,r.creator_id)
        WHERE NOT r.paused AND r.next_due_at<=now() AND s.archived_at IS NULL AND s.status<>'terminated'
          AND (m.role='owner' OR s.creator_id=m.principal_id) AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
          AND NOT EXISTS (SELECT 1 FROM mechane.managed_routine_occurrences o WHERE (o.workspace_id,o.routine_id)=(r.workspace_id,r.routine_id) AND o.state='pending')
        ORDER BY r.next_due_at,r.routine_id LIMIT $1 FOR UPDATE OF r SKIP LOCKED
      ), occurrence AS (
        INSERT INTO mechane.managed_routine_occurrences(workspace_id,routine_id,occurrence_id,manual,state,scheduled_at)
        SELECT workspace_id,routine_id,gen_random_uuid(),false,'pending',next_due_at FROM due ON CONFLICT DO NOTHING
        RETURNING workspace_id,routine_id,occurrence_id
      ) UPDATE mechane.managed_routines r SET last_occurrence_id=o.occurrence_id FROM occurrence o
        WHERE (r.workspace_id,r.routine_id)=(o.workspace_id,o.routine_id)`,
        [maxRows],
      );
    },
    async pending(maxRows: number) {
      const { rows } = await context.client.query<Key>(
        `SELECT workspace_id AS "workspaceId",routine_id AS "routineId" FROM mechane.managed_routine_occurrences
        WHERE state='pending' AND retry_at<=now() AND (dispatch_id IS NULL OR dispatch_until<=now()) ORDER BY retry_at,routine_id LIMIT $1`,
        [maxRows],
      );

      return rows;
    },
    claim: (key: Key) =>
      context.atomic(async (transaction): Promise<RoutineDelivery | undefined> => {
        const routine = [key.workspaceId, key.routineId];
        const occurrence = [...routine, key.occurrenceId ?? null];

        const locked = await transaction.client.query(
          'SELECT routine_id FROM mechane.managed_routines WHERE workspace_id=$1 AND routine_id=$2 FOR UPDATE SKIP LOCKED',
          routine,
        );

        if (locked.rows.length === 0) {
          return;
        }

        const target = await transaction.client.query<Due>(
          `SELECT r.session_id,r.instructions,r.creator_id,m.role,o.occurrence_id
        FROM mechane.managed_routines r JOIN mechane.managed_routine_occurrences o USING(workspace_id,routine_id)
        JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
        JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(r.workspace_id,r.creator_id)
        JOIN mechane.workspaces w ON w.id=r.workspace_id
        WHERE r.workspace_id=$1 AND r.routine_id=$2 AND o.state='pending' AND ($3::uuid IS NULL OR o.occurrence_id=$3) AND (NOT r.paused OR o.manual)
          AND s.archived_at IS NULL AND s.status<>'terminated' AND (m.role='owner' OR s.creator_id=m.principal_id)
          AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)`,
          occurrence,
        );

        const row = target.rows[0];

        if (row === undefined) {
          await transaction.client.query(
            "UPDATE mechane.managed_routine_occurrences SET state='cancelled',dispatch_id=NULL,dispatch_until=NULL WHERE workspace_id=$1 AND routine_id=$2 AND state='pending' AND ($3::uuid IS NULL OR occurrence_id=$3)",
            occurrence,
          );

          return;
        }

        const lease = await transaction.client.query<{ readonly dispatch_id: string }>(
          `UPDATE mechane.managed_routine_occurrences
        SET dispatch_id=gen_random_uuid(),dispatch_until=now()+interval '2 minutes' WHERE workspace_id=$1 AND routine_id=$2 AND occurrence_id=$3
        AND state='pending' AND (dispatch_id IS NULL OR dispatch_until<=now()) RETURNING dispatch_id`,
          [key.workspaceId, key.routineId, row.occurrence_id],
        );

        const dispatch = lease.rows[0];

        if (dispatch === undefined) {
          return;
        }

        return {
          scope: { workspaceId: key.workspaceId, principalId: row.creator_id, isAdmin: row.role === 'owner' },
          sessionId: row.session_id,
          routineId: key.routineId,
          occurrenceId: row.occurrence_id,
          dispatchId: dispatch.dispatch_id,
          instructions: row.instructions,
        };
      }),
    // The receiver holds this fence only around a local Pi commit. Network
    // delivery, opening the session, and budget queries run outside it.
    withAdmission: <Result>(target: AdmissionTarget, commit: () => Promise<Result>) =>
      context.atomic(async (transaction) => {
        const allowed = await transaction.client.query(
          `SELECT o.occurrence_id FROM mechane.managed_routines r
        JOIN mechane.managed_routine_occurrences o USING(workspace_id,routine_id)
        JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
        JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(r.workspace_id,r.creator_id)
        JOIN mechane.workspaces w ON w.id=r.workspace_id
        WHERE r.workspace_id=$1 AND r.agent_id=$2 AND r.session_id=$3 AND r.routine_id=$4 AND o.occurrence_id=$5
          AND o.dispatch_id=$6 AND o.dispatch_until>clock_timestamp() AND o.state='pending' AND (NOT r.paused OR o.manual)
          AND s.archived_at IS NULL AND s.status<>'terminated' AND (m.role='owner' OR s.creator_id=m.principal_id)
          AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF r,o,s,m,w`,
          [
            target.workspaceId,
            target.agentId,
            target.sessionId,
            target.routineId,
            target.occurrenceId,
            target.dispatchId,
          ],
        );

        if (allowed.rows.length === 0) {
          throw new RequestConflict({ reason: 'Routine dispatch no longer has authority over this session' });
        }

        return await commit();
      }),
    settle: (ticket: RoutineDelivery, isAdmitted: boolean) =>
      context.atomic(async (transaction) => {
        const routine = [ticket.scope.workspaceId, ticket.routineId];
        const occurrence = [...routine, ticket.occurrenceId, ticket.dispatchId, isAdmitted];

        const changed = await transaction.client.query(
          `UPDATE mechane.managed_routine_occurrences SET state=CASE WHEN $5 THEN 'admitted' ELSE 'pending' END,
        retry_at=now()+interval '1 minute',dispatch_id=NULL,dispatch_until=NULL
        WHERE workspace_id=$1 AND routine_id=$2 AND occurrence_id=$3 AND dispatch_id=$4 AND state='pending' RETURNING occurrence_id`,
          occurrence,
        );

        if (changed.rows.length > 0 && isAdmitted) {
          await transaction.client.query(
            `UPDATE mechane.managed_routines SET last_delivered_at=now(),
        next_due_at=CASE WHEN next_due_at<=now() THEN date_bin(make_interval(mins=>interval_minutes),now(),next_due_at)+make_interval(mins=>interval_minutes) ELSE next_due_at END
        WHERE workspace_id=$1 AND routine_id=$2`,
            routine,
          );
        }
      }),
  };
}
