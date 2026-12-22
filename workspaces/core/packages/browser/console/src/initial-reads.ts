import { readRequests } from '@mechane/console-data';
import type { ReadRequest } from '@mechane/console-data';
import { hasExoRequest } from './managed-navigation.ts';
import { sessionEvidenceRead } from './session-evidence-read.ts';
import type { ConsoleLocation } from './types.ts';

/** Starts the route's heading and primary content demand while local storage opens. */
export function initialReads(location: ConsoleLocation): ReadonlyArray<ReadRequest> {
  if (hasExoRequest(location)) {
    return [];
  }

  if (location.shareRequest !== undefined) {
    return [readRequests.sharingPreview(location.shareRequest)];
  }

  if (location.agent !== undefined) {
    const agent = readRequests.agent(location.agent);

    if (location.session === undefined) {
      if (location.view === 'programs') {
        // Program reads wait for the freshly admitted workspace role.
        return [agent];
      }

      if (location.view === 'routines') {
        return [agent, readRequests.routines(location.agent)];
      }

      if (location.view === 'deployments') {
        return [agent, readRequests.deployments({ agentId: location.agent, page: location.page ?? null })];
      }

      return [agent, readRequests.sessions(location.agent, location.page ?? null, location)];
    }

    return sessionReads(location, location.agent, location.session);
  }

  if (location.view === 'definition' || location.view === 'connections') {
    return [];
  }

  if (location.view === 'files') {
    return [readRequests.managedFiles(location.page ?? null)];
  }

  if (location.view === 'deployments') {
    return [readRequests.deployments({ page: location.page ?? null })];
  }

  return [readRequests.agents(location.page ?? null, location)];
}

function sessionReads(location: ConsoleLocation, agentId: string, sessionId: string): ReadonlyArray<ReadRequest> {
  // Reading conversation history can reopen a missing session actor.
  if (location.view === 'computer') {
    return [readRequests.sessionComputer(agentId, sessionId)];
  }

  const context = [readRequests.agent(agentId), readRequests.session(agentId, sessionId)];

  if (location.isSessionEvidence === true) {
    const capture = sessionEvidenceRead({ agentId, sessionId }, location);

    return capture === undefined ? context : [...context, capture];
  }

  const { thread: threadId = null, page = null, through = null } = location;

  return [
    ...context,
    readRequests.threads(agentId, sessionId),
    readRequests.sessionEvents({ agentId, sessionId, threadId, page, through }),
  ];
}
