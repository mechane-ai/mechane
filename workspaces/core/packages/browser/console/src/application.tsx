import { detailItems, detailsSurface } from '@mechane-ai/elements/collections';
import { readingSurface } from '@mechane-ai/elements/layout';
import { createConsoleDataOwner, isSignedOut, loadViewerSession, problemMessage } from '@mechane/console-data';
import type { ConsoleDataOwner, ViewerSession } from '@mechane/console-data';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ConsoleEntrance, ConsolePending, Welcome } from './entrance.tsx';
import { hasExoRequest, workspaceDestination } from './managed-navigation.ts';
import type { ConsoleNavigation } from './types.ts';
import { WorkspaceScreen } from './workspace.tsx';

type SessionState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'failed'; readonly error: unknown; readonly isRetrying: boolean }
  | { readonly kind: 'ready'; readonly session: ViewerSession };

export function ConsoleApplication({ location, navigate }: ConsoleNavigation): ReactNode {
  const [owner] = useState(createConsoleDataOwner);
  const [state, setState] = useState<SessionState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  function reconnect(): void {
    setState((previous) => (previous.kind === 'failed' ? { ...previous, isRetrying: true } : { kind: 'loading' }));
    setAttempt((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();

    void loadViewerSession(new URL(globalThis.location.origin), controller.signal).then(
      (session) => {
        if (!controller.signal.aborted) {
          setState({ kind: 'ready', session });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState(isSignedOut(error) ? { kind: 'signed-out' } : { kind: 'failed', error, isRetrying: false });
        }
      },
    );

    return () => controller.abort();
  }, [attempt]);

  if (state.kind === 'loading') {
    return <ConsolePending />;
  }

  if (state.kind === 'signed-out') {
    return <Welcome returnTo={`${globalThis.location.pathname}${globalThis.location.search}`} />;
  }

  if (state.kind === 'failed') {
    return (
      <ConsoleEntrance
        title="mechane"
        read={{
          status: 'failed',
          resourceKey: 'viewer',
          message: problemMessage(state.error),
          onRetry: state.isRetrying ? undefined : reconnect,
        }}
        errorTitle="Unable to connect"
        retryLabel="Try again"
        body={{ kind: 'single', surface: readingSurface({ sections: [] }) }}
      />
    );
  }

  return (
    <WorkspaceSelection
      key={state.session.principal.id}
      owner={owner}
      session={state.session}
      location={location}
      navigate={navigate}
      reconnect={reconnect}
    />
  );
}

function WorkspaceSelection({
  owner,
  session,
  location,
  navigate,
  reconnect,
}: ConsoleNavigation & {
  readonly owner: ConsoleDataOwner;
  readonly session: ViewerSession;
  readonly reconnect: () => void;
}): ReactNode {
  const router = useRouter();
  const preferenceKey = `mechane:workspace:${session.principal.id}`;

  const [preferred] = useState(() => {
    try {
      return localStorage.getItem(preferenceKey);
    } catch {
      // Storage can be disabled independently of an authenticated browser session.
      return null;
    }
  });

  const remembered = session.workspaces.find((candidate) => candidate.id === preferred);
  const shared = session.workspaces.filter((candidate) => candidate.kind === 'shared');
  const personal = session.workspaces.filter((candidate) => candidate.kind === 'personal');
  const defaultWorkspace = shared.length === 1 ? shared[0] : shared.length === 0 ? personal[0] : undefined;
  const isReviewing = hasExoRequest(location);
  const selectedId = location.workspace ?? (isReviewing ? personal[0]?.id : (remembered?.id ?? defaultWorkspace?.id));
  const workspace = session.workspaces.find((candidate) => candidate.id === selectedId);

  useEffect(() => {
    if (workspace === undefined || isReviewing) {
      return;
    }

    try {
      localStorage.setItem(preferenceKey, workspace.id);
    } catch {
      // A blocked preference store must not prevent opening an admitted workspace.
    }
  }, [preferenceKey, workspace, isReviewing]);

  if (workspace === undefined) {
    const fields = [...shared, ...personal].map((candidate, index) => {
      const search = workspaceDestination(location, candidate.id);

      return detailItems.link(
        candidate.kind === 'personal' ? 'Personal' : `Team ${index + 1}`,
        candidate.name,
        router.buildLocation({ to: '/', search }).publicHref,
        () => navigate(search),
      );
    });

    const guidance =
      selectedId === undefined
        ? 'This browser will remember your choice.'
        : 'Your account cannot open this workspace. Choose another workspace.';

    return (
      <ConsoleEntrance
        title={selectedId === undefined ? 'Choose a workspace' : 'Workspace unavailable'}
        body={{
          kind: 'single',
          surface: readingSurface({
            sections: [
              {
                body:
                  fields.length === 0 ? 'Your account has no workspaces. Ask a workspace owner for access.' : guidance,
              },
            ],
          }),
          properties: detailsSurface({ fields }),
        }}
      />
    );
  }

  return (
    <WorkspaceScreen
      owner={owner}
      key={`${session.principal.id}:${workspace.id}`}
      session={session}
      workspace={workspace}
      location={location}
      navigate={navigate}
      onSessionEnded={reconnect}
    />
  );
}
