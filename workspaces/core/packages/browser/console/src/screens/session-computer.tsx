import { toast } from '@mechane-ai/elements/feedback';
import type { PageActions } from '@mechane-ai/elements/layout';
import { ConfirmDialog } from '@mechane-ai/elements/overlays';
import type { ComputerReport, ConsoleData } from '@mechane/console-data';
import { SessionComputerRecord } from '@mechane/console-views';
import { MembershipRole } from '@mechane/protocol';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { Option } from 'effect';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { managedDestination } from '../managed-navigation.ts';
import { useReaderPosition } from '../navigation.tsx';
import { useSessionComputer } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';
import { useScreenLifetime } from '../use-screen-lifetime.ts';

type Props = { readonly data: ConsoleData; readonly agentId: string; readonly sessionId: string };
type Proposal = NonNullable<ComputerReport['proposal']>;

export function useComputerLink(workspace: string, agent: string, selection: ConsoleLocation) {
  const router = useRouter();

  return (session: string) => {
    const destination = managedDestination({ workspace, agent, session, view: 'computer' });

    return {
      href: router.buildLocation(destination).publicHref,
      onNavigate: () => {
        void router.navigate({ ...destination, state: { sessionReaderOrigin: { selection, steps: 1 } } });
      },
    };
  };
}

function useReturnToSession({ data, agentId }: Props) {
  const router = useRouter();
  const origin = useRouterState({ select: (state) => state.location.state.sessionReaderOrigin });
  const destination = managedDestination({ ...origin?.selection, workspace: data.workspace.id, agent: agentId });

  return {
    label: origin?.selection.session === undefined ? 'Back to sessions' : 'Back to session',
    href: router.buildLocation(destination).publicHref,
    onBack: () => {
      if (origin !== undefined) {
        router.history.go(-origin.steps);

        return;
      }

      void router.navigate({ ...destination, replace: true });
    },
  };
}

function confirmation(sessionId: string, { target, retryId }: Proposal): string {
  const head = Option.getOrNull(target.committedGeneration) ?? 'none recorded';
  const action = retryId === undefined ? 'Request a recovery save' : `Retry repair ${retryId}`;

  return `${action} for ${sessionId}, allocation ${target.generation}, on machine ${target.machineId}. Failed generation ${target.recoveryGeneration}. Last committed generation ${head}. Confirm the fault is fixed and writers are idle. Shutdown still requires a new frozen save and confirmed release.`;
}

function reportResult(outcome: Awaited<ReturnType<ConsoleData['repairComputer']>>): void {
  switch (outcome.status) {
    case 'conflict':
      toast.warning({ title: 'Repair declined', description: 'Review the current computer before trying again.' });
      return;
    case 'unavailable':
      toast.error({ title: 'Repair ID unavailable', description: 'Check tab storage and the current repair status.' });
      return;
    case 'unconfirmed':
      toast.warning({ title: 'Check the receipt for this repair', description: outcome.operationId });
      return;
    case 'pending':
      toast.info({ title: 'Recovery save requested', description: outcome.operationId });
      return;
    case 'failed':
      toast.error({ title: 'Recovery save failed', description: outcome.operationId });
      return;
    case 'committed':
      toast.success({ title: 'Recovery save committed', description: 'Check the final save and release separately.' });
  }
}

type RepairReview = {
  readonly request: Parameters<ConsoleData['repairComputer']>[0];
  readonly data: ConsoleData;
  readonly proposal: Proposal | undefined;
  readonly isReady: boolean;
};

function useRepairReview({ request, data, proposal, isReady }: RepairReview) {
  const [review, setReview] = useState<Proposal>();
  const isCurrent = useScreenLifetime();
  const actions: PageActions =
    proposal === undefined
      ? []
      : [
          {
            kind: 'local',
            label: proposal.retryId === undefined ? 'Repair workspace' : 'Retry repair',
            onAction: () => setReview(proposal),
            isDisabled: !isReady,
          },
        ];

  if (review !== undefined && (proposal?.digest !== review.digest || proposal.retryId !== review.retryId)) {
    setReview(undefined);
  }

  async function confirm(): Promise<void> {
    if (review === undefined || !isReady || proposal?.digest !== review.digest || proposal.retryId !== review.retryId) {
      throw new Error('Review the current computer before requesting a repair.');
    }

    const [result] = await Promise.allSettled([data.repairComputer(request, review)]);

    if (isCurrent() && !data.isReadRevoked(request)) {
      if (result.status === 'fulfilled') {
        reportResult(result.value);
      } else {
        toast.error({ title: 'Repair unconfirmed', description: 'Check the operation receipt.' });
      }
    }
  }

  return { actions, review, confirm, close: () => setReview(undefined) };
}

export function SessionComputer(props: Props): ReactNode {
  const { data, agentId, sessionId } = props;
  const request = useMemo(() => data.reads.sessionComputer(agentId, sessionId), [data, agentId, sessionId]);
  const reader = useReaderPosition(data.scope, request.id);
  const back = useReturnToSession(props);
  const state = useSessionComputer(data, request);
  const read = pageRead(state, request.id);
  const proposal = data.workspace.role === MembershipRole.Owner ? read.data?.proposal : undefined;
  const { actions, review, confirm, close } = useRepairReview({
    request,
    data,
    proposal,
    isReady: read.status === 'ready',
  });

  return (
    <>
      <SessionComputerRecord sessionId={sessionId} readerId={reader.id} back={back} read={read} actions={actions} />
      {review !== undefined && (
        <ConfirmDialog
          isOpen
          title="Save the original workspace?"
          description={confirmation(sessionId, review)}
          confirmLabel={review.retryId === undefined ? 'Request repair' : 'Retry same repair'}
          onOpenChange={(open) => {
            if (!open) close();
          }}
          onConfirm={confirm}
        />
      )}
    </>
  );
}
