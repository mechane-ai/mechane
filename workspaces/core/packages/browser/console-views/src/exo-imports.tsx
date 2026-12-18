import { Accordion, Muted, Stack } from '@mechane-ai/elements';
import { Details, detailItems } from '@mechane-ai/elements/collections';
import { Field, formSurface, Input } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { exoImportProgramUrl, isExoSkill } from '@mechane/protocol';
import type { catalog, OperationOutput, Workspace } from '@mechane/protocol';
import { DateTime, Option } from 'effect';
import type { RefObject } from 'react';
import { consoleTimestampOptions } from './record-time.ts';

type Review = OperationOutput<typeof catalog.reviewExoImports>;
type Source = Review['items'][number];
type ReviewProps = {
  readonly review: Review;
  readonly workspace: Pick<Workspace, 'name' | 'kind'>;
  readonly installed: ReadonlySet<string>;
  readonly isDisabled: boolean;
  readonly garminKey: RefObject<HTMLInputElement | null>;
  readonly onApprove: () => Promise<FormSubmitResult<Record<string, never>>>;
  readonly onReturn: () => void;
};

const providers = {
  'todoist': {
    name: 'Todoist',
    schedule: 'Hourly, up to 24 wakes per rolling day',
    scope:
      'exo checks both sides first. When changes need review, a model can see tasks and projects and sync edits in either direction. Empty checks use no model.',
  },
  'file-library': {
    name: 'Librarian',
    schedule: 'Daily',
    scope:
      'A model can read copies of files in the selected private folder and update metadata, collections and packets. It cannot change the originals.',
  },
  'gmail': {
    name: 'Gmail',
    schedule: 'Hourly',
    scope:
      'exo checks billing emails for subscriptions and saves receipt and invoice attachments in private Files. Google credentials stay in exo.',
  },
  'google-calendar': {
    name: 'Google Calendar',
    schedule: 'Every 15 minutes',
    scope: 'exo copies events into the selected calendars. Changes in exo stay there. Google credentials stay in exo.',
  },
  'protected-stream': {
    name: 'Garmin',
    schedule: 'Daily',
    scope:
      'The importer writes the selected Garmin data to protected sources in exo. Check that the data and any activity owner ID belong to you.',
  },
};

const metrics = {
  'garmin.sleep.v1': 'Sleep',
  'garmin.steps.v1': 'Steps',
  'garmin.vo2max.v1': 'VO₂ max',
  'garmin.activities.v1': 'Activities',
};

export function exoImportTitle(review: Review): string {
  const { sourceKind } = review.items[0];
  if (sourceKind === 'todoist') return 'Todoist sync';
  if (sourceKind === 'file-library') return 'Librarian';
  return `${providers[sourceKind].name} imports`;
}

function sourceLabel({ name, garmin, historyMonths }: Source): string {
  if (garmin !== undefined) {
    const { schema, fromDate, timeZone, ownerId } = garmin;
    const owner = ownerId === undefined ? '' : ` · Owner ID ${ownerId}`;

    const metric = metrics[schema];
    const label = name.toLowerCase() === `garmin ${metric}`.toLowerCase() ? name : `${name} · ${metric}`;
    return `${label} from ${fromDate} (${timeZone})${owner}`;
  }

  if (Option.isSome(historyMonths)) {
    const history = historyMonths.value === 1 ? '1 month' : `${historyMonths.value} months`;

    return `${name} · ${history} of history`;
  }

  return name;
}

function sourceReview(item: Source, isInstalled: boolean) {
  const action = isInstalled ? 'Installed' : item.isRenewal ? 'Renew' : item.replacesWorkId ? 'Update' : 'Install';

  return (
    <Accordion.Item key={item.sourceId} value={item.sourceId}>
      <Accordion.Header>
        <Accordion.Trigger>{`${sourceLabel(item)} · ${action}`}</Accordion.Trigger>
      </Accordion.Header>
      <Accordion.Panel>
        <Details
          items={[
            ...(item.replacesWorkId ? [detailItems.copyId('Schedule ID', item.replacesWorkId)] : []),
            detailItems.copyId('Source ID', item.sourceId),
            detailItems.copyId('exo agent ID', item.agentId),
            detailItems.copyId('Program SHA-256', item.programDigest),
          ]}
        />
      </Accordion.Panel>
    </Accordion.Item>
  );
}

type Terms = Pick<ReviewProps, 'workspace' | 'review'> & { readonly hasRenewals: boolean };

function ReviewTerms({ workspace, review, hasRenewals }: Terms) {
  const { sourceKind } = review.items[0];
  const provider = providers[sourceKind];
  const skill = isExoSkill(sourceKind);
  const updating = review.items.some((item) => !item.isRenewal && item.replacesWorkId !== undefined);
  const grant = `${review.grantDays.toLocaleString('en-US')} days`;

  return (
    <>
      <Muted>{provider.scope}</Muted>
      <Muted>exo Work wakes a dedicated agent per source. You can revoke access in each session.</Muted>
      {skill && (
        <Muted>
          The dedicated session can run Bash with a source key. Model turns can incur charges. The trial starts after
          approval.
        </Muted>
      )}
      {updating && (
        <Muted>
          Updated imports move to a new session. The previous grant ends. exo keeps your schedules and history.
          {sourceKind === 'protected-stream' && ' Each import keeps its Garmin key, start date and time zone.'}
        </Muted>
      )}
      {hasRenewals && <Muted>Renewal replaces the exo credentials and keeps the same session and program.</Muted>}
      {workspace.kind === 'shared' && <Muted>Other owners of this shared workspace can change execution access.</Muted>}
      <Details
        items={[
          detailItems.text('mechane workspace', workspace.name),
          detailItems.text('exo workspace', review.workspace),
          detailItems.text('Schedule', provider.schedule),
          detailItems.text('Access duration', grant),
          detailItems.link(
            skill ? 'Skill and runner' : 'Program',
            `${provider.name} ${skill ? 'agent' : 'importer'}`,
            exoImportProgramUrl({ sourceKind }),
            undefined,
            { isExternal: true },
          ),
          detailItems.timestamp(
            'Approve before (UTC)',
            DateTime.toEpochMillis(review.expiresAt),
            consoleTimestampOptions,
          ),
        ]}
      />
    </>
  );
}

function GarminPersonalKey({ garminKey, isDisabled }: Pick<ReviewProps, 'garminKey' | 'isDisabled'>) {
  return (
    <Field.Root isSensitive>
      <Field.Label>Garmin Personal API key</Field.Label>
      <Input
        ref={garminKey}
        type="password"
        isSensitive
        autoComplete="off"
        spellCheck={false}
        disabled={isDisabled}
        required
      />
      <Field.Description>
        Enter your own key once for all new sources. mechane stores it encrypted and keeps it out of exo.
      </Field.Description>
    </Field.Root>
  );
}

export function exoImportSurface({
  review,
  workspace,
  installed,
  isDisabled,
  garminKey,
  onApprove,
  onReturn,
}: ReviewProps) {
  function isDone(item: Source): boolean {
    return item.isInstalled || installed.has(item.sourceId);
  }

  const { sourceKind } = review.items[0];
  const pending = review.items.filter((item) => !isDone(item));
  const remaining = pending.length;
  const installedCount = review.items.length - remaining;
  const needsKey = sourceKind === 'protected-stream' && pending.some((item) => !item.isRenewal && !item.replacesWorkId);
  const submitLabel = isExoSkill(sourceKind)
    ? 'Approve agent access'
    : remaining === 1
      ? 'Approve 1 import'
      : `Approve ${remaining} imports`;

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
    children: ({ isSubmitting }) => (
      <Stack>
        <ReviewTerms workspace={workspace} review={review} hasRenewals={pending.some((item) => item.isRenewal)} />
        <Accordion.Root aria-label={exoImportTitle(review)}>
          {review.items.map((item) => sourceReview(item, isDone(item)))}
        </Accordion.Root>
        {needsKey && <GarminPersonalKey garminKey={garminKey} isDisabled={isSubmitting || isDisabled} />}
      </Stack>
    ),
  });
}
