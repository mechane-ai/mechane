import { detailsSurface } from '@mechane-ai/elements/collections';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { readingSurface, WorkspacePage } from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { exoImportSurface, exoImportTitle } from '@mechane/console-views';
import { ExoGarminKey, exoImportReturnUrl, MembershipRole } from '@mechane/protocol';
import type { CredentialValue, ExoImportSourceKind } from '@mechane/protocol';
import { Redacted, Result, Schema } from 'effect';
import { useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useExoImports } from '../reads.ts';
import type { ExoConsent } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import { useScreenLifetime } from '../use-screen-lifetime.ts';

type Installation = ExoConsent & { readonly onReturn: (sourceKind?: ExoImportSourceKind) => void };
type Ready = Extract<ReturnType<typeof useExoImports>, { kind: 'ready' }>;
const TITLE = 'exo imports';

export function ExoImportConsent({ data, requestId }: ExoConsent): ReactNode {
  const isCurrent = useScreenLifetime();

  function returnToExo(sourceKind?: ExoImportSourceKind): void {
    if (!isCurrent()) {
      return;
    }

    data.exo.close({ kind: 'exoImports', requestId });
    globalThis.location.replace(exoImportReturnUrl(sourceKind === undefined ? {} : { sourceKind }));
  }

  if (data.workspace.role !== MembershipRole.Owner) {
    return (
      <WorkspacePage
        title={TITLE}
        actions={[{ kind: 'local', label: 'Return to exo', onAction: () => returnToExo() }]}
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
  const state = useExoImports({ data, requestId });
  const resourceKey = `${data.scope}:exo-imports:${requestId}`;

  if (state.kind !== 'ready') {
    return (
      <WorkspacePage
        title={TITLE}
        read={pageRead(state, resourceKey)}
        errorTitle="Cannot verify imports. Check the workspace or reopen the request from exo."
        actions={[{ kind: 'local', label: 'Return to exo', onAction: () => onReturn() }]}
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
  const { installed, garminKey, onApprove } = useInstallation(data, requestId, review);

  return (
    <WorkspacePage
      title={exoImportTitle(review)}
      read={pageRead(state, resourceKey)}
      body={{
        kind: 'single',
        surface: exoImportSurface({
          review,
          workspace: data.workspace,
          installed,
          garminKey,
          isDisabled: state.refresh.kind !== 'idle',
          onReturn: () => onReturn(review.items[0].sourceKind),
          onApprove,
        }),
      }}
    />
  );
}

type Approval = Promise<FormSubmitResult<Record<string, never>>>;

async function withGarminKey(
  field: RefObject<HTMLInputElement | null>,
  install: (key?: CredentialValue) => Approval,
): Approval {
  const input = field.current;

  if (input === null) {
    return await install();
  }

  const key = Schema.decodeUnknownResult(ExoGarminKey)(input.value.trim());
  input.value = '';

  if (Result.isFailure(key)) {
    return { status: 'error', message: 'Enter a valid Garmin Personal API key without spaces.' };
  }

  try {
    return await install(key.success);
  } finally {
    Redacted.wipeUnsafe(key.success);
  }
}

function useInstallation(data: ConsoleData, requestId: string, review: Ready['value']) {
  const [installed, setInstalled] = useState<ReadonlySet<string>>(() => new Set());
  const isCurrent = useScreenLifetime();
  const garminKey = useRef<HTMLInputElement>(null);

  async function installRemaining(key?: CredentialValue): Approval {
    for (const item of review.items) {
      if (item.isInstalled || installed.has(item.sourceId)) {
        continue;
      }

      if (!isCurrent()) {
        return { status: 'error', message: 'Reopen this request to continue.' };
      }

      const error = {
        status: 'error',
        message: `Could not confirm ${item.name}. Retry the remaining imports or reopen the request from exo.`,
      } as const;

      try {
        const input = { requestId, digest: review.digest, sourceId: item.sourceId };
        const needsKey =
          item.sourceKind === 'protected-stream' &&
          !item.isRenewal &&
          item.replacesWorkId === undefined &&
          key !== undefined;
        const result = await data.exo.install(needsKey ? { ...input, garminKey: key } : input);

        if (Result.isFailure(result)) {
          return error;
        }
      } catch {
        return error;
      }

      if (isCurrent()) {
        setInstalled((previous) => new Set([...previous, item.sourceId]));
      }
    }

    return { status: 'ok' };
  }

  return { installed, garminKey, onApprove: () => withGarminKey(garminKey, installRemaining) };
}
