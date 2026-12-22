import { Program, ProgramNotFound, ProgramRevision, RequestConflict } from '@mechane/protocol';
import { Option, Schema } from 'effect';
import type { ProgramAgent, ProgramOperation, ProgramTarget } from './program-access.ts';

const maxPrograms = 100;

export type Selection = ProgramTarget & { readonly revision: string };
export type Draft = Selection & { readonly parentRevision: string | null; readonly digest: string };

type ListProgramsInput = ProgramOperation<ProgramAgent> & { readonly name: string | null };
type RevisionInput = ProgramOperation<ProgramTarget> & { readonly revision: string | null };

export async function listPrograms({ context, target, name }: ListProgramsInput) {
  // Drafts advance the public timestamp without resetting the active revision's failure window.
  const result = await context.client.query(
    `SELECT p.agent_id,p.name,p.head_revision,p.active_revision,greatest(p.updated_at,r.created_at) AS updated_at
     FROM mechane.programs p JOIN mechane.program_revisions r
       ON (r.workspace_id,r.agent_id,r.name,r.revision)=(p.workspace_id,p.agent_id,p.name,p.head_revision)
     WHERE p.workspace_id=$1 AND p.agent_id=$2 AND ($3::text IS NULL OR p.name=$3)
     ORDER BY updated_at DESC,p.name LIMIT $4`,
    [target.workspaceId, target.agentId, name, maxPrograms],
  );

  return Schema.decodeUnknownSync(Schema.Array(Program))(result.rows);
}

export async function findProgram({ context, target }: ProgramOperation<ProgramTarget>) {
  const programs = await listPrograms({ context, target, name: target.name });

  return programs[0] ?? null;
}

export async function requireProgram({ context, target }: ProgramOperation<ProgramTarget>) {
  const program = await findProgram({ context, target });
  if (program === null) throw new ProgramNotFound({});

  return program;
}

export async function history({ context, target, revision }: RevisionInput) {
  const result = await context.client.query(
    `SELECT r.revision,r.parent_revision,r.digest,r.created_at,EXISTS (
       SELECT 1 FROM mechane.program_runs p JOIN mechane.program_invocations i
        USING(workspace_id,agent_id,name,mode,run_id)
       WHERE (p.workspace_id,p.agent_id,p.name,p.revision)=(r.workspace_id,r.agent_id,r.name,r.revision)
        AND p.mode='test' AND i.expected_digest IS NOT NULL AND i.finished_at IS NOT NULL AND i.error IS NULL
     ) AS tested FROM mechane.program_revisions r
     WHERE r.workspace_id=$1 AND r.agent_id=$2 AND r.name=$3 AND ($4::text IS NULL OR r.revision=$4)
     ORDER BY r.created_at DESC,r.revision LIMIT 100`,
    [target.workspaceId, target.agentId, target.name, revision],
  );

  return Schema.decodeUnknownSync(Schema.Array(ProgramRevision))(result.rows);
}

export async function selectedRevision({ context, target }: ProgramOperation<Selection>) {
  const revisions = await history({ context, target, revision: target.revision });
  const revision = revisions[0];
  if (revision === undefined) throw new ProgramNotFound({});

  return revision;
}

export async function saveDraft({ context, target: draft }: ProgramOperation<Draft>) {
  const { workspaceId, agentId, name, revision, parentRevision, digest } = draft;
  const current = await findProgram({ context, target: draft });

  if (current === null) {
    const catalog = await listPrograms({ context, target: draft, name: null });
    if (catalog.length >= maxPrograms)
      throw new RequestConflict({ reason: 'This agent has reached its program limit.' });
  }

  if (current?.headRevision === revision) {
    const head = await selectedRevision({ context, target: draft });
    if (head.digest === digest && Option.getOrNull(head.parentRevision) === parentRevision) return current;
  }

  if ((current?.headRevision ?? null) !== parentRevision) {
    throw new RequestConflict({ reason: 'Reload the latest program revision before saving.' });
  }

  await context.client.query(
    `INSERT INTO mechane.program_revisions(workspace_id,agent_id,name,revision,parent_revision,digest)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [workspaceId, agentId, name, revision, parentRevision, digest],
  );

  await context.client.query(
    `INSERT INTO mechane.programs(workspace_id,agent_id,name,head_revision)
     VALUES($1,$2,$3,$4) ON CONFLICT (workspace_id,agent_id,name)
     DO UPDATE SET head_revision=EXCLUDED.head_revision`,
    [workspaceId, agentId, name, revision],
  );

  return await requireProgram({ context, target: draft });
}

export async function selectActive({ context, target, revision }: RevisionInput) {
  if (revision !== null) {
    const candidate = await selectedRevision({ context, target: { ...target, revision } });

    if (!candidate.tested) {
      throw new RequestConflict({ reason: 'Run a successful test before activating this revision.' });
    }
  }

  if (target.author !== undefined) {
    if (revision === null) throw new ProgramNotFound({});
    const current = await requireProgram({ context, target });
    if (target.author.expectedHeadRevision !== current.headRevision || revision !== current.headRevision) {
      throw new RequestConflict({ reason: 'Reload the latest revision before changing the active program.' });
    }
  }

  await context.client.query(
    `UPDATE mechane.programs SET active_revision=$4,updated_at=clock_timestamp()
     WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND active_revision IS DISTINCT FROM $4`,
    [target.workspaceId, target.agentId, target.name, revision],
  );

  return await requireProgram({ context, target });
}
