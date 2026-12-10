import { EmptyState } from '@mechane-ai/elements/feedback';
import { Workbench, WorkbenchScroll } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedSession, ReadRequest } from '@mechane/console-data';
import {
  EvidenceDetailsPlaceholder,
  ManagedEvidenceDetails,
  ManagedEvidenceList,
  ManagedEvidenceListPlaceholder,
  ManagedEvidenceRecord,
  SessionPagination,
} from '@mechane/console-views';
import { consoleSessionEvidencePath, consoleSessionEvidenceViewerPath } from '@mechane/protocol';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ListPage } from '../list-page.tsx';
import { managedDestination } from '../managed-navigation.ts';
import { useManagedPaging } from '../managed-paging.ts';
import { useSessionArtifact, useSessionEvidence } from '../managed-reads.ts';
import { RouteLink, useReaderPosition } from '../navigation.tsx';
import { ResourceView } from '../resource.tsx';
import type { ResourceState } from '../resource.tsx';
import { sessionEvidenceRead } from '../session-evidence-read.ts';
import type { ConsoleLocation } from '../types.ts';

type SessionScope = { readonly agentId: string; readonly sessionId: string; readonly workspaceId: string };

type CaptureBack = { readonly backHref: string; readonly onBack: () => void };

type EvidenceScreenProps = {
  readonly data: ConsoleData;
  readonly read: ResourceState<ManagedSession>;
  readonly agentId: string;
  readonly sessionId: string;
  readonly location: ConsoleLocation;
};

export function ManagedSessionEvidence({ data, read, agentId, sessionId, location }: EvidenceScreenProps): ReactNode {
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

    if (read.kind === 'ready' && request?.kind === 'sessionArtifact') {
      return (
        <SessionCapture key={request.id} data={data} scope={scope} request={request} back={back} readerId={reader.id} />
      );
    }

    return (
      <ManagedEvidenceRecord {...back}>
        <ResourceView state={read} label="Loading session evidence" placeholder={<EvidenceDetailsPlaceholder />}>
          {() => <EmptyState title="Evidence link unavailable" />}
        </ResourceView>
      </ManagedEvidenceRecord>
    );
  }

  return (
    <ListPage
      kind="sessionEvidence"
      location={location}
      title={read.kind === 'ready' ? `Evidence · ${read.value.title ?? read.value.agentName}` : 'Evidence'}
      leading={
        <RouteLink
          {...managedDestination({
            ...origin?.selection,
            workspace: scope.workspaceId,
            agent: scope.agentId,
            session: scope.sessionId,
          })}
          replace
          onClick={(event) => {
            const isCommand = event.metaKey || event.ctrlKey;
            const isModified = isCommand || event.shiftKey || event.altKey;

            if (origin === undefined || event.button !== 0 || isModified) {
              return;
            }

            event.preventDefault();
            router.history.go(-origin.steps);
          }}
        >
          Back to session
        </RouteLink>
      }
    >
      <ResourceView state={read} label="Loading session evidence" placeholder={<ManagedEvidenceListPlaceholder />}>
        {(_session, notice) => (
          <Workbench>
            <WorkbenchScroll label="Session evidence" scrollRestorationId={reader.id} bleed="full">
              {notice}
              {request?.kind === 'sessionEvidence' ? (
                <SessionCaptures data={data} location={location} scope={scope} request={request} />
              ) : (
                <EmptyState title="Evidence link unavailable" />
              )}
            </WorkbenchScroll>
          </Workbench>
        )}
      </ResourceView>
    </ListPage>
  );
}

function SessionCaptures({
  data,
  location,
  request,
  scope,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
  readonly request: ReadRequest<'sessionEvidence'>;
  readonly scope: SessionScope;
}): ReactNode {
  const router = useRouter();
  const selectedRow = useRouterState({ select: (state) => state.location.state.sessionEvidenceReturn });
  const page = useSessionEvidence(data, request);
  const paging = useManagedPaging(location, scope.workspaceId);

  return (
    <ResourceView state={page} placeholder={<ManagedEvidenceListPlaceholder />} label="Loading session captures">
      {(value, notice) => (
        <>
          {notice}
          <ManagedEvidenceList
            artifacts={value.items}
            focusRowId={selectedRow}
            href={(artifactId) => consoleSessionEvidenceViewerPath({ ...scope, artifactId })}
            onOpen={(artifactId) => {
              globalThis.history.replaceState(
                { ...router.history.location.state, sessionEvidenceReturn: artifactId },
                '',
              );
              void router.navigate({
                to: '/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence/$artifactId',
                params: { ...scope, artifactId },
                state: (prior) => ({ ...prior, sessionGalleryOrigin: location }),
              });
            }}
          />
          <SessionPagination onPrevious={paging.previous} onNext={paging.next(value.next)} />
        </>
      )}
    </ResourceView>
  );
}

function SessionCapture({
  back,
  readerId,
  data,
  request,
  scope,
}: {
  readonly data: ConsoleData;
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
      kind={state.kind === 'ready' ? state.value.kind : undefined}
      evidenceLink={state.kind === 'ready' ? evidenceLink : undefined}
    >
      <ResourceView state={state} placeholder={<EvidenceDetailsPlaceholder />} label="Loading capture">
        {(artifact) => (
          <ManagedEvidenceDetails
            artifact={artifact}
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
        )}
      </ResourceView>
    </ManagedEvidenceRecord>
  );
}
