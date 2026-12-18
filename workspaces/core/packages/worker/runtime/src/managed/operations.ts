import { decodeManagedInput, failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import type { ManagedAgentRuntime } from './client.ts';
import {
  ManagedDelegationBudgetUpdate,
  ManagedDelegationLeaseLoss,
  ManagedDelegationOpen,
  ManagedDelegationOrigin,
  ManagedDelegationSend,
} from './delegation/protocol.ts';
import {
  receiveDelegationBudgetUpdate,
  receiveDelegationDelete,
  receiveDelegationOpen,
  receiveDelegationSend,
  receiveDelegationStop,
} from './delegation/receiver.ts';
import { receiveDelegateWorkerLeaseLoss } from './delegation/worker-loss.ts';
import type { ManagedAgentEngine } from './engine.ts';
import type { ManagedAgentScope } from './protocol.ts';
import {
  admissionMethod,
  ManagedExoWake,
  ManagedFailedInputResume,
  ManagedSessionMutation,
  ManagedSessionOpen,
  ManagedSessionSend,
  ManagedSessionThreadReference,
  ManagedWakeClaim,
  ManagedWorkerLease,
} from './protocol.ts';
import { recoverManagedWorkerLease } from './worker-loss.ts';

type Operation = {
  readonly scope: ManagedAgentScope;
  readonly method: string;
  readonly input: unknown;
  readonly engine: ManagedAgentEngine;
};

export const managedWriteOperations: ReadonlySet<string> = new Set<keyof ManagedAgentRuntime | 'sendWorkerResults'>([
  'open',
  'send',
  'sendWorkerResults',
  'resumeFailedInput',
  'exoWake',
  'claimWakeCommand',
  'mutateSession',
  'archiveThread',
  'delegateUpdateBudget',
  'delegateOpen',
  'delegateSend',
  'delegateStop',
  'delegateDelete',
  'loseWorkerLease',
  'delegateLoseWorkerLease',
]);

async function admitBatch({ method, input, engine }: Operation): Promise<Response> {
  const batch = decodeManagedInput(ManagedSessionSend, input);

  if (method !== admissionMethod(batch)) {
    return failManagedRequest(HttpStatusCode.Conflict, 'The caller does not support worker result reconciliation');
  }

  return Response.json(await engine.send(batch));
}

export async function runManagedOperation({ method, input, engine, scope }: Operation): Promise<Response> {
  switch (method) {
    case 'claimWakeCommand':
      return Response.json(await engine.claimWakeCommand(decodeManagedInput(ManagedWakeClaim, input)));
    case 'loseWorkerLease':
      await recoverManagedWorkerLease(engine, decodeManagedInput(ManagedWorkerLease, input));

      return Response.json(null);
    case 'delegateUpdateBudget':
      return Response.json(
        await receiveDelegationBudgetUpdate(engine, scope, decodeManagedInput(ManagedDelegationBudgetUpdate, input)),
      );
    case 'delegateDelete':
      return Response.json(
        await receiveDelegationDelete(engine, scope, decodeManagedInput(ManagedDelegationOrigin, input)),
      );
    case 'delegateLoseWorkerLease':
      return Response.json(
        await receiveDelegateWorkerLeaseLoss(engine, scope, decodeManagedInput(ManagedDelegationLeaseLoss, input)),
      );
    case 'delegateStop':
      return Response.json(
        await receiveDelegationStop(engine, scope, decodeManagedInput(ManagedDelegationOrigin, input)),
      );
    case 'delegateOpen':
      return Response.json(
        await receiveDelegationOpen(engine, scope, decodeManagedInput(ManagedDelegationOpen, input)),
      );
    case 'delegateSend':
      return Response.json(
        await receiveDelegationSend(engine, scope, decodeManagedInput(ManagedDelegationSend, input)),
      );
    case 'open':
      return Response.json(await engine.open(decodeManagedInput(ManagedSessionOpen, input)));
    case 'send':
    case 'sendWorkerResults':
      return await admitBatch({ method, input, engine, scope });
    case 'resumeFailedInput':
      return Response.json(await engine.resumeFailedInput(decodeManagedInput(ManagedFailedInputResume, input)));
    case 'exoWake':
      return Response.json(await engine.exoWake(decodeManagedInput(ManagedExoWake, input)));
    case 'archiveThread':
      return Response.json(await engine.archiveThread(decodeManagedInput(ManagedSessionThreadReference, input)));
    case 'mutateSession':
      return Response.json(await engine.mutateSession(decodeManagedInput(ManagedSessionMutation, input)));
    default:
      return failManagedRequest(HttpStatusCode.NotFound, 'Unknown managed agent operation');
  }
}
