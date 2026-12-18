import type { ControlStore } from '@mechane/control-store';
import { KeyUnrecognized, bearerAuthorization } from '@mechane/protocol';
import { BYTES_PER_KIBIBYTE, HttpMethod, HttpHeader, MediaType, HttpStatusCode, RecordId } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { readTextBody } from '../http/body.ts';
import { Changes } from './program-decisions.ts';
import { decideChanges } from './program.ts';
import type { InvokeProgram } from './program.ts';

type Skill = NonNullable<Awaited<ReturnType<ControlStore['managed']['exoImports']['skillForWake']>>>;
type Run = {
  readonly runId: string;
  readonly grantId: string;
  readonly occurrenceId: string;
  readonly resolveSkill: () => Promise<Skill>;
  readonly invoke: InvokeProgram;
};
const identity = { sourceId: RecordId, runId: RecordId } as const;
const Check = Schema.Struct({ ...identity, state: Schema.Literals(['complete', 'review', 'pending', 'program']) });
type Check = typeof Check.Type;
const Wake = Schema.Struct({ ...identity, state: Schema.Literals(['review', 'pending']) });
const Batch = Schema.Union([
  Schema.Struct({ ...identity, state: Schema.Literal('program'), claimId: RecordId, changes: Changes }),
  Schema.Struct({ ...identity, state: Schema.Literal('review'), claimId: RecordId, changes: Schema.Tuple([]) }),
  Schema.Struct({
    ...identity,
    state: Schema.Literals(['complete', 'pending']),
    claimId: Schema.Null,
    changes: Schema.Tuple([]),
  }),
]);
const strict = { onExcessProperty: 'error' } as const;
const decodeCheck = Schema.decodeUnknownSync(Schema.fromJsonString(Check), strict);
const decodeWake = Schema.decodeUnknownSync(Schema.fromJsonString(Wake), strict);
const decodeBatch = Schema.decodeUnknownSync(Schema.fromJsonString(Batch), strict);

const TIMEOUT_MS = 8000;
const BATCH_LIMIT = 4;
const BATCH_BYTES = 16 * BYTES_PER_KIBIBYTE;
type Operation = 'check' | 'program/review' | 'program/apply' | 'program/wake';
type Target = { readonly sourceId: string; readonly runId: string; readonly operation: Operation };
type CheckState = Exclude<Check['state'], 'program'>;
type RunClientInput = { readonly run: Run; readonly skill: Skill; readonly signal: AbortSignal };
type PostInput<Proof extends Check> = {
  readonly operation: Operation;
  readonly decode: (text: string) => Proof;
  readonly fields?: object;
};

function checkUrl({ sourceId, runId, operation }: Target) {
  return `https://exo.systems/v1/imports/${encodeURIComponent(sourceId)}/work-runs/${encodeURIComponent(runId)}/${operation}`;
}

function runClient({ run, skill, signal }: RunClientInput) {
  const { runId, grantId, occurrenceId } = run;
  const { EXO_SOURCE_ID: sourceId, EXO_WORKSPACE: workspace, EXO_AGENT_SESSION: sessionId } = skill.variables;
  const target = skill.sourceKind === 'todoist' ? { sessionId, grantId, occurrenceId } : { sessionId };

  return async function post<Proof extends Check>({ operation, decode, fields }: PostInput<Proof>) {
    const current = operation === 'check' ? skill : await run.resolveSkill();
    if (current.variables.EXO_AGENT_SESSION !== sessionId || current.variables.EXO_SOURCE_ID !== sourceId) {
      throw new KeyUnrecognized({});
    }

    try {
      const response = await fetch(checkUrl({ sourceId, runId, operation }), {
        method: HttpMethod.Post,
        redirect: 'manual',
        signal,
        headers: {
          [HttpHeader.ContentType]: MediaType.Json,
          'exo-workspace': workspace,
          [HttpHeader.Authorization]: bearerAuthorization({ token: Redacted.value(current.secret) }),
        },
        body: JSON.stringify({ ...target, ...fields }),
      });
      if (response.status !== HttpStatusCode.Ok || response.redirected) {
        await response.body?.cancel();
        if (response.status === HttpStatusCode.Unauthorized || response.status === HttpStatusCode.Forbidden)
          throw new KeyUnrecognized({});
        return null;
      }
      const isBatch = operation === 'program/review' || operation === 'program/apply';
      const text = await readTextBody(response, isBatch ? BATCH_BYTES : BYTES_PER_KIBIBYTE, 'strict');
      const proof = decode(text);

      return proof.sourceId === sourceId && proof.runId === runId ? proof : null;
    } catch (error) {
      if (error instanceof KeyUnrecognized) throw error;
      return null;
    }
  };
}

// Only exo can confirm completion or authorize a model turn. A program failure requires a fresh budget decision.
export async function checkSkillRun(run: Run): Promise<CheckState> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const skill = await run.resolveSkill();
  const post = runClient({ run, skill, signal });
  const proof = await post({ operation: 'check', decode: decodeCheck });
  if (proof?.state !== 'program') return proof?.state ?? 'pending';
  if (skill.sourceKind !== 'todoist') return 'pending';

  async function requestWake(claimId: string) {
    const wake = await post({ operation: 'program/wake', decode: decodeWake, fields: { claimId } });
    return wake?.state ?? 'pending';
  }

  let batch = await post({ operation: 'program/review', decode: decodeBatch });
  for (let index = 0; index < BATCH_LIMIT && batch?.state === 'program'; index += 1) {
    const { claimId, changes, sourceId } = batch;
    if (signal.aborted) return 'pending';

    const decisions = await decideChanges({ changes, sourceId, agentId: skill.managedAgentId, invoke: run.invoke });
    if (decisions === null) return await requestWake(claimId);

    const application = { claimId, decisions };
    const fields = index + 1 === BATCH_LIMIT ? { ...application, yield: true } : application;
    batch = await post({ operation: 'program/apply', decode: decodeBatch, fields });
  }
  if (batch?.state === 'review') return await requestWake(batch.claimId);

  return batch?.state === 'complete' ? 'complete' : 'pending';
}
