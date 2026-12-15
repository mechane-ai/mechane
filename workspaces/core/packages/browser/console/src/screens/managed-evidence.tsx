import { CollectionPage } from '@mechane-ai/elements/collections';
import { mapReadState } from '@mechane-ai/elements/feedback';
import type { PageRead } from '@mechane-ai/elements/feedback';
import { readingSurface, RecordPage } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedSession, ReadRequest } from '@mechane/console-data';
import { managedEvidenceSurface, ManagedEvidenceRecord } from '@mechane/console-views';
import { consoleSessionEvidencePath, consoleSessionEvidenceViewerPath } from '@mechane/protocol';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useListQuery } from '../list-query.ts';
import { managedDestination } from '../managed-navigation.ts';
import { collectionPagination, useManagedPaging } from '../managed-paging.ts';
import { sessionPageRead, useSessionArtifact, useSessionEvidence } from '../managed-reads.ts';
import { useReaderPosition } from '../navigation.tsx';
import { pageRead, useInitialPageRead } from '../resource.tsx';
import { sessionEvidenceRead } from '../session-evidence-read.ts';
import type { ConsoleLocation } from '../types.ts';

type SessionScope = { readonly agentId: string; readonly sessionId: string; readonly workspaceId: string };

type CaptureBack = { readonly backHref: string; readonly onBack: () => void };

type EvidenceScreenProps = {
  readonly data: ConsoleData;
  readonly sessionRead: PageRead<ManagedSession>;
  readonly agentId: string;
  readonly sessionId: string;
  readonly location: ConsoleLocation;
};

export function ManagedSessionEvidence({
  data,
  sessionRead,
  agentId,
  sessionId,
  location,
}: EvidenceScreenProps): ReactNode {
  const router = useRouter();
  const history = useRouterState({ select: (state) => state.location.state });
  const scope = { workspaceId: data.workspace.id, agentId, sessionId };

  const request = useMemo(() => sessionEvidenceRead({ agentId, sessionId }, location), [agentId, sessionId, location]);

  const origin = history.sessionReaderOrigin;
  const reader = useReaderPosition(data.scope, request?.id ?? 'missing-evidence');

  if (location.artifact !== undefined) {
    const gallery = history.sessionGalleryOrigin;
    const destination = managedDestination({
      ...gallery,
      workspace: scope.workspaceId,
      agent: agentId,
      session: sessionId,
      isSessionEvidence: true,
    });

    const back = {
      backHref: router.buildLocation(destination).publicHref,
      onBack: () => {
        if (gallery !== undefined) {
          router.history.go(-1);

          return;
        }

        void router.navigate({
          ...destination,
          replace: true,
          state: origin === undefined ? {} : { sessionReaderOrigin: origin },
        });
      },
    };

    if (request?.kind === 'sessionArtifact') {
      return (
        <SessionCapture
          key={request.id}
          data={data}
          sessionRead={sessionRead}
          scope={scope}
          request={request}
          back={back}
          readerId={reader.id}
        />
      );
    }

    return (
      <RecordPage
        back={{ label: 'Back to evidence', href: back.backHref, onBack: back.onBack }}
        title="Capture"
        read={sessionRead}
        body={{ kind: 'single', surface: readingSurface({ sections: [{ body: 'Evidence link unavailable' }] }) }}
      />
    );
  }

  const destination = managedDestination({
    ...origin?.selection,
    workspace: scope.workspaceId,
    agent: scope.agentId,
    session: scope.sessionId,
  });
  const back = {
    label: 'Back to session',
    href: router.buildLocation(destination).publicHref,
    onBack: () => {
      if (origin === undefined) {
        void router.navigate({ ...destination, replace: true });

        return;
      }
      router.history.go(-origin.steps);
    },
  };

  if (request?.kind !== 'sessionEvidence') {
    return (
      <RecordPage
        title="Evidence"
        back={back}
        body={{ kind: 'single', surface: readingSurface({ sections: [{ body: 'Evidence link unavailable' }] }) }}
      />
    );
  }

  return (
    <SessionCaptures
      data={data}
      request={request}
      scope={scope}
      location={location}
      readerId={reader.id}
      back={back}
      sessionRead={sessionRead}
    />
  );
}

function SessionCaptures({
  data,
  location,
  request,
  scope,
  sessionRead,
  readerId,
  back,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
  readonly request: ReadRequest<'sessionEvidence'>;
  readonly scope: SessionScope;
  readonly sessionRead: PageRead<ManagedSession>;
  readonly readerId: string;
  readonly back: { label: string; href: string; onBack: () => void };
}): ReactNode {
  const router = useRouter();
  const selectedRow = useRouterState({ select: (state) => state.location.state.sessionEvidenceReturn });
  const evidence = useSessionEvidence(data, request);
  const read = pageRead(evidence, request.id);
  const page = useInitialPageRead(sessionRead, read);
  const paging = useManagedPaging(location, scope.workspaceId);
  const query = useListQuery('sessionEvidence', location);

  return (
    <CollectionPage
      read={page}
      back={back}
      title={(session) => `Evidence · ${session.title ?? session.agentName}`}
      scrollRestorationId={readerId}
      body={{
        kind: 'single',
        surface: managedEvidenceSurface({
          read: mapReadState(read, (result: NonNullable<typeof read.data>) => result.items),
          query,
          focusRowId: selectedRow,
          ...collectionPagination(paging.previous, paging.next(read.data?.next ?? null)),
          href: (artifactId) => consoleSessionEvidenceViewerPath({ ...scope, artifactId }),
          onOpen: (artifactId) => {
            globalThis.history.replaceState(
              { ...router.history.location.state, sessionEvidenceReturn: artifactId },
              '',
            );
            void router.navigate({
              to: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence/$artifactId',
              params: { ...scope, artifactId },
              state: (prior) => ({ ...prior, sessionGalleryOrigin: location }),
            });
          },
        }),
      }}
    />
  );
}

function SessionCapture({
  back,
  sessionRead,
  readerId,
  data,
  request,
  scope,
}: {
  readonly data: ConsoleData;
  readonly sessionRead: PageRead<ManagedSession>;
  readonly request: ReadRequest<'sessionArtifact'>;
  readonly back: CaptureBack;
  readonly readerId: string;
  readonly scope: SessionScope;
}): ReactNode {
  const state = useSessionArtifact(data, request);
  const [mediaAttempt, setMediaAttempt] = useState(0);
  const [hasMediaFailed, setFailed] = useState(false);
  const path = { ...scope, artifactId: request.artifactId };

  const evidenceLink = new URL(consoleSessionEvidenceViewerPath(path), globalThis.location.origin).href;

  return (
    <ManagedEvidenceRecord
      {...back}
      readerId={readerId}
      read={sessionPageRead(sessionRead, pageRead(state, request.id))}
      evidenceLink={evidenceLink}
      contentSrc={consoleSessionEvidencePath({ ...path, includeContent: true })}
      mediaAttempt={mediaAttempt}
      mediaFailure={hasMediaFailed ? 'unavailable' : undefined}
      onMediaError={() => {
        setFailed(true);
        void Promise.allSettled([data.refresh(request)]);
      }}
      onRetryMedia={() => {
        setFailed(false);
        setMediaAttempt((attempt) => attempt + 1);
        void Promise.allSettled([data.refresh(request)]);
      }}
    />
  );
}
