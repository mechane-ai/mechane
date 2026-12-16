import type { ControlStore } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import { MANAGED_EXECUTION_REQUEST_MAX_BYTES, SandboxCheckpointResult } from '@mechane/sandbox-wire';
import { Result, Schema } from 'effect';
import { readTextBody } from '../http/body.ts';
import { ManagedHttpError } from './http-error.ts';
import { workerBearer } from './work-auth.ts';

type Worker = ControlStore['managed']['worker'];
type Allocations = Pick<Worker['allocations'], 'authorizeComputer'>;
type Grant = NonNullable<Awaited<ReturnType<Allocations['authorizeComputer']>>>;
type Checkpoint = {
  readonly request: Request;
  readonly submit: (body: string) => Promise<Response>;
  readonly worker: Pick<Worker, 'digestWorkToken' | 'stop'> & { readonly allocations: Allocations };
  readonly grant: Grant;
};

const decodeFailure = Schema.decodeUnknownResult(Schema.fromJsonString(SandboxCheckpointResult.cases.Failed), {
  onExcessProperty: 'error',
});
const committed = SandboxCheckpointResult.cases.Committed;
const decodeCommit = Schema.decodeUnknownResult(Schema.fromJsonString(committed));

export async function submitInstalledToolCheckpoint({ request, submit, worker, grant }: Checkpoint): Promise<Response> {
  const body = await readTextBody(request, MANAGED_EXECUTION_REQUEST_MAX_BYTES);
  const reply = await submit(body);

  if (reply.ok) {
    return await verifyCheckpointReply(reply);
  }

  if (reply.status !== HttpStatusCode.PreconditionFailed) {
    await reply.body?.cancel();

    return new Response(null, { status: reply.status });
  }

  const failure = decodeFailure(await reply.text());

  if (Result.isSuccess(failure)) {
    await stopRejectedWorker({ request, worker, grant });
  }

  return new Response(null, { status: reply.status });
}

/** Older guests treat HTTP 200 as permission to publish the tool result. */
async function verifyCheckpointReply(reply: Response): Promise<Response> {
  if (reply.status === HttpStatusCode.Accepted || reply.status === HttpStatusCode.NoContent) {
    await reply.body?.cancel();

    return new Response(null, { status: reply.status });
  }

  if (reply.status === HttpStatusCode.Ok) {
    const receipt = decodeCommit(await reply.text());

    if (Result.isSuccess(receipt)) {
      return Response.json(Schema.encodeSync(committed)(receipt.success));
    }
  } else {
    await reply.body?.cancel();
  }

  throw new ManagedHttpError(HttpStatusCode.BadGateway, 'The computer returned an invalid checkpoint response');
}

/** Older guests rerun unanswered tools on reconnect. Graceful stop lets lease recovery replay only committed results. */
async function stopRejectedWorker({ request, worker, grant }: Omit<Checkpoint, 'submit'>): Promise<void> {
  const token = workerBearer(request);
  const { sessionId, workspaceId, environmentId, workId, generation } = grant;
  const current = await worker.allocations.authorizeComputer({ token, sessionId, access: 'checkpoint' });

  if (
    current === null ||
    current.generation !== generation ||
    current.workId !== workId ||
    current.agentId !== grant.agentId ||
    current.sessionId !== sessionId ||
    current.workspaceId !== workspaceId ||
    current.environmentId !== environmentId
  ) {
    return;
  }

  const tokenHash = worker.digestWorkToken(token);

  await worker.stop({ workspaceId, environmentId, workId, tokenHash, shouldForce: false });
}
