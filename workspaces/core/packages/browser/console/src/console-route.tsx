import { Outlet, useMatch, useNavigate, useParams, useRouterState, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ConsoleApplication } from './application.tsx';
import { managedDestination, managedSearch, sessionSearch } from './managed-navigation.ts';
import type { ConsoleLocation } from './types.ts';

export function ConsoleRoute(): ReactNode {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();

  const evidenceRoute = useMatch({
    from: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence',
    shouldThrow: false,
  });

  // A pending URL can drop the computer view before its session unmounts. Keep both on the same route match.
  const params = useParams({ strict: false });
  const search = useSearch({ strict: false });

  if (pathname === '/welcome') {
    return <Outlet />;
  }

  function selectedLocation(): ConsoleLocation {
    if (params.workspaceId !== undefined && params.agentId !== undefined) {
      const query =
        params.sessionId !== undefined && evidenceRoute === undefined ? sessionSearch(search) : managedSearch(search);

      return {
        ...query,
        workspace: params.workspaceId,
        agent: params.agentId,
        ...(evidenceRoute === undefined ? {} : { isSessionEvidence: true }),
        ...(params.artifactId === undefined ? {} : { artifact: params.artifactId }),
        ...(params.sessionId === undefined ? {} : { session: params.sessionId }),
      };
    }

    return search;
  }

  const location = selectedLocation();

  return (
    <ConsoleApplication
      location={location}
      navigate={(next) => {
        if (next.workspace !== undefined && next.agent !== undefined) {
          void navigate(managedDestination({ ...next, workspace: next.workspace, agent: next.agent }));

          return;
        }

        void navigate({ to: '/', search: next });
      }}
    />
  );
}
