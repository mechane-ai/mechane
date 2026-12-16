import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Session } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import type { WithControl } from '../actor/types.ts';
import { listManagedEvents, managedEventTail, readManagedEventTail } from './event-log/read.ts';
import type { ManagedEvent, ManagedEventPageInput, ManagedEventScope } from './protocol.ts';
import { sessionState } from './scheduler.ts';
import { readManagedThread } from './thread-records.ts';
import { readPublishedUsagePage } from './usage-projection.ts';
import { admitWorkerExposure } from './worker-exposure.ts';

type ReaderOwner = { readonly workspaceId: string; readonly withControl: WithControl };

type EventView = ReaderOwner & {
  readonly session: Session;
  readonly flushUsage: (sessionId?: string) => Promise<void>;
};

type ChangesInput = ManagedEventScope & Pick<ManagedEventPageInput, 'limit'> & { readonly offset: number };

async function deliverWorkerPage(
  { session, workspaceId, withControl }: EventView,
  scope: ManagedEventScope,
  rows: ReadonlyArray<ManagedEvent>,
) {
  if (scope.workerLeaseId === undefined) {
    return false;
  }

  const lease = { sessionId: scope.sessionId, leaseId: scope.workerLeaseId };

  const admitted = await withControl(
    async (store) =>
      await store.managed.worker.withWorkerDispatch({ workspaceId, ...lease }, () =>
        admitWorkerExposure(session, lease, rows),
      ),
  );

  if (admitted === null) {
    failManagedRequest(HttpStatusCode.Forbidden, 'The worker lease cannot receive events');
  }

  return true;
}

export function createManagedEventView(view: EventView) {
  const { session, flushUsage } = view;

  async function eventScope<T extends ManagedEventScope>(input: T) {
    const { threadId, ...scope } = input;

    return await session.commit(async (transaction) => {
      const state = await sessionState(transaction, input.sessionId);

      if (threadId === undefined || threadId === state.threadId) {
        return scope;
      }

      await readManagedThread(transaction, input.sessionId, threadId);

      return { ...scope, threadId };
    }, BACKGROUND_CONTEXT);
  }

  async function events(input: ManagedEventPageInput) {
    const scope = await eventScope(input);
    const page = await listManagedEvents(session, scope);

    if (await deliverWorkerPage(view, input, page.data)) {
      return page;
    }

    return await readPublishedUsagePage({ harness: session, localId: input.sessionId, flush: flushUsage }, page);
  }

  async function tail(input: ManagedEventScope & { readonly lastEventId?: string | undefined }) {
    const scope = await eventScope(input);

    return await managedEventTail(session, scope);
  }

  async function changes(input: ChangesInput, alreadyMirrored?: (id: string) => Promise<boolean>) {
    const scope = await eventScope(input);
    const page = await readManagedEventTail(session, scope, alreadyMirrored);

    if (await deliverWorkerPage(view, input, page.data)) {
      return page;
    }

    await flushUsage(input.sessionId);

    return await readPublishedUsagePage({ harness: session, localId: input.sessionId, flush: flushUsage }, page);
  }

  return { changes, events, tail };
}
