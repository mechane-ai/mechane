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
    'If your enrolled CLI lacks exo work run execute, follow the exo CLI skill to update your configured official installation and keep the existing agent identity.',
    `In the enrolled exo agent directory, run exo work run execute ${runId} --json.`,
    'Follow the exo CLI skill to recover from an interruption. Stop if authentication or work access is refused.',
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
