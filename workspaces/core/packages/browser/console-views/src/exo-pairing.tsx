import { Muted, Stack } from '@mechane-ai/elements';
import { Details, detailItems } from '@mechane-ai/elements/collections';
import { FormField, formSurface } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { readingSurface } from '@mechane-ai/elements/layout';
import { ExoPairPurpose } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import { DateTime } from 'effect';
import { grantExpiryOptions } from './record-time.ts';

type Review = OperationOutput<typeof catalog.reviewExoPairing>;
type Target = Review['targets'][number];
type Selection = { readonly digest: string };

type PairingProps = {
  readonly review: Review;
  readonly workspace: string;
  readonly isDisabled: boolean;
  readonly onApprove: (target: Target) => Promise<FormSubmitResult<Selection>>;
  readonly onReturn: () => void;
};

function PairingTerms({ review, workspace }: Pick<PairingProps, 'review' | 'workspace'>) {
  const isProgram = review.purpose === ExoPairPurpose.Program;

  return (
    <>
      <Muted>
        {isProgram
          ? 'exo sends data to this program and receives its result. Approval covers this tested revision and future revisions you or an authorized agent activate. The program has no model or network access.'
          : 'Each run opens a new session with access only to exo tools. Each can cost up to US$0.50 and last up to 10 minutes. exo can start multiple runs.'}
      </Muted>
      <Details
        items={[
          detailItems.text('exo workspace', review.workspace),
          detailItems.text('mechane workspace', workspace),
          ...(review.datasetName === undefined ? [] : [detailItems.text('Dataset', review.datasetName)]),
          ...(review.datasetId === undefined ? [] : [detailItems.copyId('Dataset ID', review.datasetId)]),
          ...(review.program === undefined ? [] : [detailItems.text('Program', review.program)]),
          detailItems.text('Access duration', `${review.grantDays.toLocaleString('en-US')} days`),
          detailItems.timestamp('Approve before', DateTime.toEpochMillis(review.expiresAt), grantExpiryOptions),
        ]}
      />
    </>
  );
}

function SessionChoice({ targets, digest }: Pick<Review, 'targets'> & Selection) {
  const selected = targets.find((target) => target.digest === digest);
  const items = targets.map((target) => ({
    value: target.digest,
    label: `${target.agentName} · ${target.title.trim() === '' ? target.sessionId : target.title.trim()}`,
  }));

  return (
    <>
      <FormField.Select
        name="digest"
        label="Agent and session"
        placeholder="Choose a session"
        items={items}
        hint="exo cannot wake this session. To revoke access, open exo Work access in the selected session."
        required
      />
      {selected !== undefined && (
        <Details
          items={[
            detailItems.copyId('Session ID', selected.sessionId),
            ...(selected.revision === undefined ? [] : [detailItems.copyId('Active revision', selected.revision)]),
          ]}
        />
      )}
    </>
  );
}

export function exoPairingTitle({ purpose }: Pick<Review, 'purpose'>) {
  return purpose === ExoPairPurpose.Program ? 'Let exo run a program' : 'Let exo start paid agent runs';
}

export function exoPairingSurface({ review, workspace, isDisabled, onApprove, onReturn }: PairingProps) {
  const isProgram = review.purpose === ExoPairPurpose.Program;
  const { targets } = review;

  if (targets.length === 0) {
    const body = isProgram
      ? `No eligible session for ${review.program}. Activate a tested revision and start a session with the same agent in your Personal workspace. Then reopen the request from exo.`
      : 'No eligible session. Start a session with an agent you created in your Personal workspace, then reopen the request from exo.';

    return readingSurface({ sections: [{ body }] });
  }

  return formSurface<Selection>({
    recordKey: targets.map((target) => target.digest).join(','),
    initialValue: { digest: targets.length === 1 ? (targets[0]?.digest ?? '') : '' },
    submitLabel: isProgram ? 'Approve program access' : 'Approve paid runs',
    pendingLabel: 'Connecting…',
    isDisabled,
    onCancel: onReturn,
    onSuccess: onReturn,
    onSubmit: async ({ digest }) => {
      const selected = targets.find((target) => target.digest === digest);

      if (selected === undefined) {
        return { status: 'field-errors', fieldErrors: { digest: 'Choose a session.' } };
      }

      return await onApprove(selected);
    },
    children: ({ values }) => (
      <Stack>
        <PairingTerms review={review} workspace={workspace} />
        <SessionChoice targets={targets} digest={values.digest} />
      </Stack>
    ),
  });
}
