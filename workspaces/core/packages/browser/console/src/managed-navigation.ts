import { RoutineId } from '@mechane/records';
import { Result, Schema } from 'effect';
import type { ConsoleLocation } from './types.ts';

function agentViewSearch(value: unknown): Pick<ConsoleLocation, 'view'> {
  switch (value) {
    case 'routines':
    case 'deployments':
      return { view: value };

    default:
      return {};
  }
}

export function managedDestination({
  workspace,
  agent,
  session,
  isSessionEvidence,
  artifact,
  thread,
  page,
  through,
  eventId,
  search: text,
  filter,
  view,
}: ConsoleLocation & { readonly workspace: string; readonly agent: string }) {
  const search = {
    ...(text !== undefined && { search: text }),
    ...(filter !== undefined && { filter }),
    ...(thread === undefined ? {} : { thread }),
    ...(page === undefined ? {} : { page }),
    ...(through === undefined ? {} : { through }),
    ...(eventId === undefined ? {} : { eventId }),
  };

  if (session === undefined) {
    return {
      to: '/workspaces/$workspaceId/agents/$agentId' as const,
      params: { workspaceId: workspace, agentId: agent },
      search: { ...search, ...agentViewSearch(view) },
    };
  }

  const params = { workspaceId: workspace, agentId: agent, sessionId: session };

  if (isSessionEvidence === true) {
    return artifact === undefined
      ? { to: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence' as const, params, search }
      : {
          to: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence/$artifactId' as const,
          params: { ...params, artifactId: artifact },
          search,
        };
  }

  return {
    to: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId' as const,
    params,
    search: view === 'computer' ? { view } : search,
  };
}

/** Each nested path determines its agent and session; query parameters select only the view within that path. */
export function managedSearch(
  search: Readonly<Record<string, unknown>>,
): Pick<ConsoleLocation, 'thread' | 'page' | 'through' | 'eventId' | 'search' | 'filter' | 'view'> {
  return {
    ...tableSearch(search),
    ...(typeof search['thread'] === 'string' ? { thread: search['thread'] } : {}),
    ...(typeof search['through'] === 'string' && Number.isFinite(Date.parse(search['through']))
      ? { through: search['through'] }
      : {}),
    ...(typeof search['eventId'] === 'string' ? { eventId: search['eventId'] } : {}),
    ...(typeof search['page'] === 'string' ? { page: search['page'] } : {}),
    ...agentViewSearch(search['view']),
  };
}

export function tableSearch(search: Readonly<Record<string, unknown>>) {
  return {
    ...(typeof search['search'] === 'string' && search['search'] !== '' && { search: search['search'] }),
    ...(typeof search['filter'] === 'string' && search['filter'] !== '' && { filter: search['filter'] }),
  };
}

export function sessionSearch(search: Readonly<Record<string, unknown>>) {
  if (search['view'] === 'computer') {
    return { view: 'computer' } as const;
  }

  const wakeRequest = Schema.decodeUnknownResult(RoutineId)(search['wakeRequest']);
  const wakeReviewPair = Schema.decodeUnknownResult(RoutineId)(search['wakeReviewPair']);

  return {
    ...managedSearch(search),
    ...(Result.isSuccess(wakeRequest) && { wakeRequest: wakeRequest.success }),
    ...(Result.isSuccess(wakeReviewPair) && { wakeReviewPair: wakeReviewPair.success }),
  };
}

export function workspaceDestination(
  { exoInstall, shareRequest }: ConsoleLocation,
  workspace: string,
): ConsoleLocation {
  if (exoInstall !== undefined) {
    return { workspace, exoInstall };
  }

  return shareRequest === undefined ? { workspace } : { workspace, shareRequest };
}
