import { ManagedRuntimeError } from '@mechane/model-gateway';
import { KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { ManagedRequest } from '../managed/types.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'sessions' | 'wakeInstalledSession'>;
type Grant = Awaited<ReturnType<Services['store']['managed']['exoWakes']['reserve']>>;

type Delivery = Pick<Grant, 'scope' | 'sessionId' | 'grantId' | 'commandDigest' | 'credentialRevision'> & {
  readonly occurrenceId: string;
  readonly runId: string;
};

function renderWakeMessage(runId: string) {
  const text = [
    `exo Work run ${runId}`,
    '',
    'If your enrolled CLI lacks exo work run execute, follow the exo CLI skill to update your configured official installation and keep the existing agent identity.',
    `In the enrolled exo agent directory, run exo work run execute ${runId} --json.`,
    'Follow the exo CLI skill to recover from an interruption. Stop if authentication or work access is refused.',
  ].join('\n');

  return [{ type: 'user.message', content: [{ type: 'text', text }] }];
}

export async function deliverExoWake(services: Services, delivery: Delivery): Promise<boolean> {
  const { scope, sessionId, grantId, occurrenceId, runId, commandDigest, credentialRevision } = delivery;
  const runtime = await getSessionRuntime({ ...services, scope }, sessionId);

  try {
    const events = await runtime.exoWake({
      sessionId,
      exoWake: { grantId, occurrenceId, runId, commandDigest, credentialRevision },
      events: commandDigest === null ? renderWakeMessage(runId) : [],
    });

    return events.length === 1;
  } catch (error) {
    if (error instanceof ManagedRuntimeError && error.status === HttpStatusCode.Unauthorized) {
      throw new KeyUnrecognized({});
    }

    if (commandDigest !== null && error instanceof ManagedRuntimeError && error.status === HttpStatusCode.Forbidden) {
      throw new RequestConflict({ reason: 'The installed session cannot accept this wake command' });
    }

    throw error;
  }
}
