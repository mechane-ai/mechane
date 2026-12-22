import { ProgramName, ProgramRevisionId } from '@mechane/protocol';
import { RoutineId } from '@mechane/records';
import { Result, Schema } from 'effect';
import type { ConsoleLocation } from './types.ts';

type AgentSearch = Pick<ConsoleLocation, 'view' | 'program' | 'revision'>;

type AgentViewSearchInput = Partial<Readonly<Record<keyof AgentSearch, unknown>>>;

function agentViewSearch({ view, program, revision }: AgentViewSearchInput): AgentSearch {
  switch (view) {
    case 'programs':
      if (!Schema.is(ProgramName)(program) || (revision !== undefined && !Schema.is(ProgramRevisionId)(revision))) {
        return { view };
      }

      return { view, program, ...(revision === undefined ? {} : { revision }) };
    case 'routines':
    case 'deployments':
      return { view };

    default:
      return {};
  }
}

type ManagedLocation = ConsoleLocation & { readonly workspace: string; readonly agent: string };

export function managedDestination(location: ManagedLocation) {
  const { workspace, agent, session, isSessionEvidence, artifact, view, program, revision } = location;
  const { thread, page, through, eventId, search: text, filter } = location;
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
      search: { ...search, ...agentViewSearch({ view, program, revision }) },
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
): Pick<ConsoleLocation, 'thread' | 'page' | 'through' | 'eventId' | 'search' | 'filter'> & AgentSearch {
  return {
    ...tableSearch(search),
    ...(typeof search['thread'] === 'string' ? { thread: search['thread'] } : {}),
    ...(typeof search['through'] === 'string' && Number.isFinite(Date.parse(search['through']))
      ? { through: search['through'] }
      : {}),
    ...(typeof search['eventId'] === 'string' ? { eventId: search['eventId'] } : {}),
    ...(typeof search['page'] === 'string' ? { page: search['page'] } : {}),
    ...agentViewSearch(search),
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

export function hasExoRequest(location: ConsoleLocation): boolean {
  return location.exoInstall !== undefined || location.exoPair !== undefined;
}

export function workspaceDestination(
  { exoInstall, exoPair, shareRequest }: ConsoleLocation,
  workspace: string,
): ConsoleLocation {
  if (exoPair !== undefined) {
    return { workspace, exoPair };
  }

  if (exoInstall !== undefined) {
    return { workspace, exoInstall };
  }

  return shareRequest === undefined ? { workspace } : { workspace, shareRequest };
}
