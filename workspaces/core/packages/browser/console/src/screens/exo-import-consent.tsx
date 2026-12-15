import { detailsSurface } from '@mechane-ai/elements/collections';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { readingSurface, WorkspacePage } from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { exoImportSurface } from '@mechane/console-views';
import { EXO_IMPORT_RETURN_URL, MembershipRole } from '@mechane/protocol';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useExoImports } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import { useScreenLifetime } from '../use-screen-lifetime.ts';

type Consent = { readonly data: ConsoleData; readonly requestId: string };
type Installation = Consent & { readonly onReturn: () => void };
type Ready = Extract<ReturnType<typeof useExoImports>, { kind: 'ready' }>;
const TITLE = 'Gmail imports';

export function ExoImportConsent({ data, requestId }: Consent): ReactNode {
  const isCurrent = useScreenLifetime();

  function returnToExo(): void {
    if (!isCurrent()) {
      return;
    }

    data.exoImports.close(requestId);
    globalThis.location.replace(EXO_IMPORT_RETURN_URL);
  }

  if (data.workspace.role !== MembershipRole.Owner) {
    return (
      <WorkspacePage
        title={TITLE}
        actions={[{ kind: 'local', label: 'Return to exo', onAction: returnToExo }]}
        body={{
          kind: 'single',
          surface: readingSurface({ sections: [{ body: 'Choose a mechane workspace you own to approve imports.' }] }),
        }}
      />
    );
  }

  return <Review data={data} requestId={requestId} onReturn={returnToExo} />;
}

function Review({ data, requestId, onReturn }: Installation): ReactNode {
  const state = useExoImports(data, requestId);
  const resourceKey = `${data.scope}:exo-imports:${requestId}`;

  if (state.kind !== 'ready') {
    return (
      <WorkspacePage
        title={TITLE}
        read={pageRead(state, resourceKey)}
        errorTitle="Cannot verify imports. Check the workspace or reopen the request from exo."
        actions={[{ kind: 'local', label: 'Return to exo', onAction: onReturn }]}
        body={{ kind: 'single', surface: detailsSurface({ fields: [], placeholderRows: 5 }) }}
      />
    );
  }

  return (
    <Install
      key={state.value.digest}
      data={data}
      requestId={requestId}
      onReturn={onReturn}
      state={state}
      resourceKey={resourceKey}
    />
  );
}

function Install({
  data,
  requestId,
  onReturn,
  state,
  resourceKey,
}: Installation & { readonly state: Ready; readonly resourceKey: string }): ReactNode {
  const review = state.value;
  const { installed, onApprove } = useInstallation(data, requestId, review);

  return (
    <WorkspacePage
      title={TITLE}
      read={pageRead(state, resourceKey)}
      body={{
        kind: 'single',
        surface: exoImportSurface({
          review,
          workspace: data.workspace,
          installed,
          isDisabled: state.refresh.kind !== 'idle',
          onReturn,
          onApprove,
        }),
      }}
    />
  );
}

function useInstallation(data: ConsoleData, requestId: string, review: Ready['value']) {
  const [installed, setInstalled] = useState<ReadonlySet<string>>(() => new Set());
  const isCurrent = useScreenLifetime();

  async function onApprove(): Promise<FormSubmitResult<Record<string, never>>> {
    for (const item of review.items) {
      if (item.isInstalled || installed.has(item.sourceId)) {
        continue;
      }

      if (!isCurrent()) {
        return { status: 'error', message: 'Reopen this request to continue.' };
      }

      try {
        await data.exoImports.install(requestId, review.digest, item.sourceId);
      } catch {
        return {
          status: 'error',
          message: `Could not confirm ${item.name}. Retry the remaining imports or reopen the request from exo.`,
        };
      }

      if (isCurrent()) {
        setInstalled((previous) => new Set([...previous, item.sourceId]));
      }
    }

    return { status: 'ok' };
  }

  return { installed, onApprove };
}
