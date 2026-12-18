import { ManagedRuntimeError } from '@mechane/model-gateway';
import { KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { checkSkillRun } from '../exo-imports/check.ts';
import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { SessionServices } from '../managed/session-runtime.ts';
import type { ProgramService } from '../programs/service.ts';

type Grant = Awaited<ReturnType<SessionServices['store']['managed']['exoWakes']['reserve']>>;

type Delivery = Pick<Grant, 'scope' | 'sessionId' | 'grantId' | 'commandDigest' | 'credentialRevision' | 'isSkill'> & {
  readonly occurrenceId: string;
  readonly runId: string;
};

function renderWakeMessage({ runId, isSkill }: Delivery) {
  const text = [
    `exo Work run ${runId}`,
    '',
    isSkill
      ? `Follow the installed skill. Run node /workspace/agent.mjs work run execute ${runId} --json.`
      : `In the enrolled exo agent directory, run exo work run execute ${runId} --json.`,
    'Follow the assigned skill to recover from an interruption. Stop if authentication or work access is refused.',
  ].join('\n');

  return [{ type: 'user.message', content: [{ type: 'text', text }] }];
}

type WakeServices = SessionServices & { readonly programs: ProgramService };

type CheckAssignmentInput = { readonly services: WakeServices; readonly delivery: Delivery };

async function checkAssignment({ services, delivery }: CheckAssignmentInput) {
  const { scope, sessionId, grantId, occurrenceId, runId, commandDigest, credentialRevision } = delivery;
  const target = { workspaceId: scope.workspaceId, sessionId, grantId, credentialRevision };
  if (commandDigest !== null) throw new KeyUnrecognized({});
  return await checkSkillRun({
    grantId,
    occurrenceId,
    runId,
    resolveSkill: async () => {
      const skill = await services.store.managed.exoImports.skillForWake(target);
      if (skill === null) throw new KeyUnrecognized({});
      return skill;
    },
    invoke: async (request) => {
      return await services.programs.invoke({
        ...request,
        workspaceId: scope.workspaceId,
        principalId: scope.principalId,
        runId,
        live: { sessionId, grantId, occurrenceId, credentialRevision },
      });
    },
  });
}

export async function deliverExoWake(services: WakeServices, delivery: Delivery): Promise<boolean> {
  const { scope, sessionId, grantId, occurrenceId, runId, commandDigest, credentialRevision } = delivery;
  if (delivery.isSkill) {
    const result = await checkAssignment({ services, delivery });
    if (result === 'complete') return true;
    if (result === 'pending') return false;
  }
  const runtime = await getSessionRuntime({ ...services, scope }, sessionId);

  try {
    const events = await runtime.exoWake({
      sessionId,
      exoWake: { grantId, occurrenceId, runId, commandDigest, credentialRevision },
      events: commandDigest === null ? renderWakeMessage(delivery) : [],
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
