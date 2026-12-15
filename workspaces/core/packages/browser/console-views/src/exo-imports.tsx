import { Accordion, Muted, Stack } from '@mechane-ai/elements';
import { Details, detailItems } from '@mechane-ai/elements/collections';
import { formSurface } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { EXO_IMPORT_PROGRAM_URL } from '@mechane/protocol';
import type { catalog, OperationOutput, Workspace } from '@mechane/protocol';
import { DateTime } from 'effect';
import { consoleTimestampOptions } from './record-time.ts';

type Review = OperationOutput<typeof catalog.reviewExoImports>;
type Source = Review['items'][number];
type ReviewProps = {
  readonly review: Review;
  readonly workspace: Pick<Workspace, 'name' | 'kind'>;
  readonly installed: ReadonlySet<string>;
  readonly isDisabled: boolean;
  readonly onApprove: () => Promise<FormSubmitResult<Record<string, never>>>;
  readonly onReturn: () => void;
};

function sourceReview(item: Source, isInstalled: boolean) {
  const history = item.historyMonths === 1 ? '1 month' : `${item.historyMonths} months`;
  const action = isInstalled ? 'Installed' : item.isRenewal ? 'Renew' : 'Install';

  return (
    <Accordion.Item key={item.sourceId} value={item.sourceId}>
      <Accordion.Header>
        <Accordion.Trigger>{`${item.name} · ${history} of history · ${action}`}</Accordion.Trigger>
      </Accordion.Header>
      <Accordion.Panel>
        <Details
          items={[
            detailItems.copyId('Source ID', item.sourceId),
            detailItems.copyId('exo agent ID', item.agentId),
            detailItems.copyId('Program SHA-256', item.programDigest),
          ]}
        />
      </Accordion.Panel>
    </Accordion.Item>
  );
}

export function exoImportSurface({ review, workspace, installed, isDisabled, onApprove, onReturn }: ReviewProps) {
  function isDone(item: Source): boolean {
    return item.isInstalled || installed.has(item.sourceId);
  }

  const installedCount = review.items.filter(isDone).length;
  const remaining = review.items.length - installedCount;
  const grant = `${review.grantDays.toLocaleString('en-US')} days`;
  const submitLabel = remaining === 1 ? 'Approve 1 import' : `Approve ${remaining} imports`;

  return formSurface<Record<string, never>>({
    recordKey: review.digest,
    initialValue: {},
    submitLabel: remaining === 0 ? 'Return to exo' : submitLabel,
    pendingLabel: `Installing… ${installedCount} of ${review.items.length} complete`,
    onSubmit: onApprove,
    onSuccess: onReturn,
    onCancel: remaining > 0 ? onReturn : undefined,
    cancelLabel: installedCount > 0 ? 'Return to exo' : 'Cancel',
    isDisabled,
    children: (
      <Stack>
        <Muted>
          exo Work can wake a separate agent for each mailbox to run the pinned Gmail importer. You can revoke access in
          each session. Renewing rotates credentials and keeps the same session and command.
        </Muted>
        {workspace.kind === 'shared' && (
          <Muted>Other owners of this shared workspace can change execution access.</Muted>
        )}
        <Details
          items={[
            detailItems.text('mechane workspace', workspace.name),
            detailItems.text('exo workspace', review.workspace),
            detailItems.text('Access duration', grant),
            detailItems.link('Program', 'Gmail importer', EXO_IMPORT_PROGRAM_URL, undefined, { isExternal: true }),
            detailItems.timestamp(
              'Approve before (UTC)',
              DateTime.toEpochMillis(review.expiresAt),
              consoleTimestampOptions,
            ),
          ]}
        />
        <Accordion.Root aria-label="Gmail imports">
          {review.items.map((item) => sourceReview(item, isDone(item)))}
        </Accordion.Root>
      </Stack>
    ),
  });
}
