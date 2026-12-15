import { EXO_WAKE_SHORT_GRANT_DAYS } from '@mechane/protocol';
import type { catalog, ExoWakeGrantDays, OperationInput } from '@mechane/protocol';
import type { ManagedSessionId, RoutineId, WorkspaceId } from '@mechane/records';
import type { ConsoleApi } from './api.ts';
import type { ReadKind } from './requests.ts';

type RoutineAction = 'createRoutine' | 'pauseRoutine' | 'resumeRoutine' | 'runRoutine';
type RoutineInput<Name extends RoutineAction> = Omit<OperationInput<(typeof catalog)[Name]>, 'workspaceId'>;

type RoutineCommands = {
  readonly api: ConsoleApi;
  readonly workspaceId: WorkspaceId;
  readonly refreshKind: (kind: ReadKind) => Promise<void>;
};

type PairTarget = Omit<OperationInput<typeof catalog.getReviewClientPair>, 'workspaceId'>;
type ApprovePair = Omit<OperationInput<typeof catalog.approveReviewClientPair>, 'workspaceId'>;
type ApproveWake = Omit<OperationInput<typeof catalog.approveExoWakeRequest>, 'workspaceId'>;

export function createRoutineCommands({ api, workspaceId, refreshKind }: RoutineCommands) {
  async function saveRoutine<Name extends RoutineAction>(name: Name, input: RoutineInput<Name>) {
    const result = await api(name, { ...input, workspaceId });

    void Promise.allSettled([refreshKind('routines')]);

    return result;
  }

  return {
    listReviewPairs: (sessionId: ManagedSessionId, signal?: AbortSignal) =>
      api('listReviewClientPairs', { workspaceId, sessionId }, signal),
    reviewPair: (input: PairTarget, signal?: AbortSignal) =>
      api('getReviewClientPair', { workspaceId, ...input }, signal),
    approveReviewPair: (input: ApprovePair) => api('approveReviewClientPair', { workspaceId, ...input }),
    revokeReviewPair: (input: PairTarget) => api('revokeReviewClientPair', { workspaceId, ...input }),
    approveWakeRequest: ({ grantDays = EXO_WAKE_SHORT_GRANT_DAYS, ...target }: ApproveWake) => {
      if (grantDays === EXO_WAKE_SHORT_GRANT_DAYS) {
        return api('approveExoWakeRequest', { workspaceId, ...target });
      }

      return api('approveExoWakeRequest', { workspaceId, ...target, grantDays });
    },
    listWakeCredentials: (sessionId: ManagedSessionId, signal?: AbortSignal) =>
      api('listExoWakes', { workspaceId, sessionId }, signal),
    issueWakeCredential: (sessionId: ManagedSessionId, grantDays: ExoWakeGrantDays) => {
      if (grantDays === EXO_WAKE_SHORT_GRANT_DAYS) {
        return api('issueExoWake', { workspaceId, sessionId });
      }

      return api('issueExoWake', { workspaceId, sessionId, grantDays });
    },
    revokeWakeCredential: (sessionId: ManagedSessionId, grantId: RoutineId) =>
      api('revokeExoWake', { workspaceId, sessionId, grantId }),
    create: (input: RoutineInput<'createRoutine'>) => saveRoutine('createRoutine', input),
    pause: (input: RoutineInput<'pauseRoutine'>) => saveRoutine('pauseRoutine', input),
    resume: (input: RoutineInput<'resumeRoutine'>) => saveRoutine('resumeRoutine', input),
    run: (input: RoutineInput<'runRoutine'>) => saveRoutine('runRoutine', input),
  };
}
