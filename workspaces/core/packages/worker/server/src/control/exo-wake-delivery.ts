import { ManagedRuntimeError } from '@mechane/model-gateway';
import { KeyUnrecognized } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { ManagedRequest } from '../managed/types.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'sessions' | 'wakeInstalledSession'>;
type Grant = Awaited<ReturnType<Services['store']['managed']['exoWakes']['reserve']>>;

type Delivery = Pick<Grant, 'scope' | 'sessionId' | 'grantId'> & {
  readonly occurrenceId: string;
  readonly runId: string;
};

export async function deliverExoWake(services: Services, delivery: Delivery): Promise<boolean> {
  const { scope, sessionId, grantId, occurrenceId, runId } = delivery;
  const runtime = await getSessionRuntime({ ...services, scope }, sessionId);

  const text = [
    `exo Work run ${runId}`,
    '',
    'If your enrolled CLI lacks work run claim, update it using the exo CLI skill for your configured official installation and keep the existing agent identity.',
    `In the enrolled exo agent directory, run exo work run claim ${runId} --json.`,
    `Use its sourceId to run exo connection google-calendar source sync SOURCE_ID --occurrence-id ${runId} --json.`,
    'Follow the exo CLI skill to recover from an interruption. Stop if authentication or the claim is refused.',
  ].join('\n');

  try {
    const events = await runtime.exoWake({
      sessionId,
      exoWake: { grantId, occurrenceId },
      events: [{ type: 'user.message', content: [{ type: 'text', text }] }],
    });

    return events.length === 1;
  } catch (error) {
    if (error instanceof ManagedRuntimeError && error.status === HttpStatusCode.Unauthorized) {
      throw new KeyUnrecognized({});
    }

    throw error;
  }
}
