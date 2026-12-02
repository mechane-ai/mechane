import { Button, Heading, Muted, Stack } from '@mechane-ai/elements';
import { EmptyState } from '@mechane-ai/elements/feedback';
import { createConsoleDataOwner, isSignedOut, loadViewerSession, problemMessage } from '@mechane/console-data';
import type { ConsoleDataOwner, ViewerSession } from '@mechane/console-data';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ConsoleEntrance, ConsolePending, Welcome } from './entrance.tsx';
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
    return (
      <Welcome returnTo={`${globalThis.location.pathname}${globalThis.location.search}${globalThis.location.hash}`} />
    );
  }

  if (state.kind === 'failed') {
    return (
      <ConsoleEntrance>
        <div role="alert">
          <EmptyState
            title="Unable to connect"
            action={
              <Button onClick={reconnect} isPending={state.isRetrying} pendingLabel="Trying again…">
                Try again
              </Button>
            }
          >
            {problemMessage(state.error)}
          </EmptyState>
        </div>
      </ConsoleEntrance>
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
  const selectedId = location.workspace ?? remembered?.id ?? defaultWorkspace?.id;
  const workspace = session.workspaces.find((candidate) => candidate.id === selectedId);

  useEffect(() => {
    if (workspace === undefined) {
      return;
    }

    try {
      localStorage.setItem(preferenceKey, workspace.id);
    } catch {
      // A blocked preference store must not prevent opening an admitted workspace.
    }
  }, [preferenceKey, workspace]);

  if (selectedId === undefined) {
    return (
      <ConsoleEntrance>
        <Stack>
          <Heading>Choose a workspace</Heading>
          <Muted>Your choice will be remembered on this browser.</Muted>
          {[...shared, ...personal].map((candidate) => (
            <Button
              key={candidate.id}
              onClick={() =>
                navigate({
                  ...(location.shareRequest === undefined ? {} : { shareRequest: location.shareRequest }),
                  workspace: candidate.id,
                })
              }
            >
              {candidate.kind === 'personal' ? `Personal · ${candidate.name}` : candidate.name}
            </Button>
          ))}
        </Stack>
      </ConsoleEntrance>
    );
  }

  if (workspace === undefined) {
    return (
      <ConsoleEntrance>
        <EmptyState
          title="Workspace unavailable"
          action={<Button onClick={() => navigate({})}>Choose another workspace</Button>}
        >
          Your account cannot open this workspace.
        </EmptyState>
      </ConsoleEntrance>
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
