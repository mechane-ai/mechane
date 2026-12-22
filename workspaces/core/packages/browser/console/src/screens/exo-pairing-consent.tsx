import { detailsSurface } from '@mechane-ai/elements/collections';
import { readingSurface, WorkspacePage } from '@mechane-ai/elements/layout';
import { exoPairingSurface, exoPairingTitle } from '@mechane/console-views';
import { ExoPairPurpose, MembershipRole } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import { Result } from 'effect';
import type { ReactNode } from 'react';
import { useExoPairing } from '../reads.ts';
import type { ExoConsent } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import { useScreenLifetime } from '../use-screen-lifetime.ts';

type Review = OperationOutput<typeof catalog.reviewExoPairing>;
type ApproveInput = ExoConsent & { readonly target: Review['targets'][number] };
type Pairing = ExoConsent & { readonly onReturn: (review?: Review) => void };
const TITLE = 'Connect exo to mechane';

function returnUrl(review?: Review) {
  if (review?.purpose === ExoPairPurpose.Program && review.datasetId !== undefined) {
    return `https://exo.systems/data?id=${encodeURIComponent(review.datasetId)}&tab=updates`;
  }

  return review?.purpose === ExoPairPurpose.Sealed ? 'https://exo.systems/runs?tab=agent-runs' : 'https://exo.systems';
}

export function ExoPairingConsent({ data, requestId }: ExoConsent): ReactNode {
  const isCurrent = useScreenLifetime();

  function returnToExo(review?: Review) {
    if (isCurrent()) {
      data.exo.close({ kind: 'exoPairing', requestId });
      globalThis.location.replace(returnUrl(review));
    }
  }

  if (data.workspace.kind !== 'personal' || data.workspace.role !== MembershipRole.Owner) {
    return (
      <WorkspacePage
        title={TITLE}
        actions={[{ kind: 'local', label: 'Return to exo', onAction: () => returnToExo() }]}
        body={{
          kind: 'single',
          surface: readingSurface({ sections: [{ body: 'Choose your Personal workspace to approve this request.' }] }),
        }}
      />
    );
  }

  return <PairingReview data={data} requestId={requestId} onReturn={returnToExo} />;
}

function PairingReview({ data, requestId, onReturn }: Pairing): ReactNode {
  const state = useExoPairing({ data, requestId });
  const read = pageRead(state, `${data.scope}:exo-pairing:${requestId}`);

  if (state.kind !== 'ready') {
    return (
      <WorkspacePage
        title={TITLE}
        read={read}
        errorTitle="Cannot verify the request. Sign in with the same GitHub account or start again from exo."
        actions={[{ kind: 'local', label: 'Return to exo', onAction: () => onReturn() }]}
        body={{ kind: 'single', surface: detailsSurface({ fields: [], placeholderRows: 5 }) }}
      />
    );
  }

  const review = state.value;

  function close() {
    onReturn(review);
  }

  return (
    <WorkspacePage
      title={exoPairingTitle(review)}
      read={read}
      actions={review.targets.length === 0 ? [{ kind: 'local', label: 'Return to exo', onAction: close }] : []}
      body={{
        kind: 'single',
        surface: exoPairingSurface({
          review,
          workspace: data.workspace.name,
          isDisabled: state.refresh.kind !== 'idle',
          onApprove: (target) => approve({ data, requestId, target }),
          onReturn: close,
        }),
      }}
    />
  );
}

async function approve({ data, requestId, target }: ApproveInput) {
  const { sessionId, digest } = target;
  const error = {
    status: 'error',
    message: 'Could not confirm access. Retry or reopen this request from exo.',
  } as const;

  try {
    const result = await data.exo.pair({ requestId, sessionId, digest });

    return Result.isSuccess(result) ? ({ status: 'ok' } as const) : error;
  } catch {
    return error;
  }
}
