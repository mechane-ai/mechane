import type { ControlStore } from '@mechane/control-store';
import { KeyUnrecognized, bearerAuthorization } from '@mechane/protocol';
import { BYTES_PER_KIBIBYTE, HttpMethod, HttpHeader, MediaType, HttpStatusCode, RecordId } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { readTextBody } from '../http/body.ts';

type Skill = Awaited<ReturnType<ControlStore['managed']['exoImports']['skillForWake']>>;
type Run = { readonly runId: string; readonly skill: Skill };
type Target = { readonly sourceId: string; readonly runId: string };
const Check = Schema.Struct({
  sourceId: RecordId,
  runId: RecordId,
  state: Schema.Literals(['complete', 'review', 'pending']),
});
const decodeCheck = Schema.decodeUnknownSync(Schema.fromJsonString(Check), { onExcessProperty: 'error' });
const TIMEOUT_MS = 8000;

function checkUrl({ sourceId, runId }: Target) {
  return `https://exo.systems/v1/imports/${encodeURIComponent(sourceId)}/work-runs/${encodeURIComponent(runId)}/check`;
}

// Only exo can confirm completion or authorize a model turn for this run.
export async function checkSkillRun({ runId, skill }: Run): Promise<typeof Check.Type.state> {
  const { EXO_SOURCE_ID: sourceId, EXO_WORKSPACE: workspace, EXO_AGENT_SESSION: sessionId } = skill.variables;

  try {
    const response = await fetch(checkUrl({ sourceId, runId }), {
      method: HttpMethod.Post,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        [HttpHeader.ContentType]: MediaType.Json,
        'exo-workspace': workspace,
        [HttpHeader.Authorization]: bearerAuthorization({ token: Redacted.value(skill.secret) }),
      },
      body: JSON.stringify({ sessionId }),
    });

    if (response.status !== HttpStatusCode.Ok || response.redirected) {
      await response.body?.cancel();

      if (response.status === HttpStatusCode.Unauthorized || response.status === HttpStatusCode.Forbidden)
        throw new KeyUnrecognized({});

      return 'pending';
    }

    const text = await readTextBody(response, BYTES_PER_KIBIBYTE, 'strict');
    const proof = decodeCheck(text);

    if (proof.sourceId !== sourceId || proof.runId !== runId) return 'pending';

    return proof.state;
  } catch (error) {
    if (error instanceof KeyUnrecognized) throw error;

    return 'pending';
  }
}
