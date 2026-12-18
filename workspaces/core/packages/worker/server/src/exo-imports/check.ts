import type { ControlStore } from '@mechane/control-store';
import { KeyUnrecognized, bearerAuthorization } from '@mechane/protocol';
import { BYTES_PER_KIBIBYTE, HttpMethod, HttpHeader, MediaType, HttpStatusCode, RecordId } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { readTextBody } from '../http/body.ts';

type Skill = NonNullable<Awaited<ReturnType<ControlStore['managed']['exoImports']['skillForWake']>>>;
const Check = Schema.Struct({
  sourceId: RecordId,
  runId: RecordId,
  state: Schema.Literals(['complete', 'review', 'pending']),
});
const TIMEOUT_MS = 8000;

function checkUrl({ sourceId, runId }: { readonly sourceId: string; readonly runId: string }) {
  return `https://exo.systems/v1/imports/${sourceId}/work-runs/${runId}/check`;
}

// Only exo can confirm an empty run. Ambiguity cannot authorize a model turn.
export async function checkSkillRun({
  skill,
  runId,
}: {
  readonly skill: Skill;
  readonly runId: string;
}): Promise<typeof Check.Type.state> {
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
    const proof = Schema.decodeUnknownSync(Schema.fromJsonString(Check))(
      await readTextBody(response, BYTES_PER_KIBIBYTE, 'strict'),
    );
    return proof.sourceId === sourceId && proof.runId === runId ? proof.state : 'pending';
  } catch (error) {
    if (error instanceof KeyUnrecognized) throw error;
    return 'pending';
  }
}
