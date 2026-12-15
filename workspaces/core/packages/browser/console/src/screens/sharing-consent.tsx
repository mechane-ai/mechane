import { Button, Muted, Row, Stack, Subheading } from '@mechane-ai/elements';
import { detailItems, Details, detailsSurface } from '@mechane-ai/elements/collections';
import { FormField, formSurface } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { readingSurface, WorkspacePage } from '@mechane-ai/elements/layout';
import { problemMessage } from '@mechane/console-data';
import type { ConsoleData } from '@mechane/console-data';
import { consoleTimestampOptions } from '@mechane/console-views';
import { MembershipRole, SharingGrantDays } from '@mechane/protocol';
import { ManagedAgentId, RoutineId } from '@mechane/records';
import { DateTime, Result } from 'effect';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useSharingPreview } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import { useScreenLifetime } from '../use-screen-lifetime.ts';
import { ShareAgentPicker, SharedDeploymentPicker, SharedRoutinePicker } from './sharing-selection.tsx';

const durationOptions = [
  { value: String(SharingGrantDays.Default), label: '30 days' },
  { value: String(SharingGrantDays.OneYear), label: '1 year (365 days)' },
  { value: String(SharingGrantDays.Maximum), label: '3 years (1,095 days)' },
];

type ConsentProps = { readonly data: ConsoleData; readonly requestId: string; readonly onCancel: () => void };
type AgentChoice = { readonly id: string; readonly name: string };

type Access = {
  readonly routineIds: ReadonlyArray<string>;
  readonly deploymentIds: ReadonlyArray<string>;
  readonly durationDays: string;
};

const initialAccess: Access = { routineIds: [], deploymentIds: [], durationDays: String(SharingGrantDays.Default) };

export function SharingConsent({ data, requestId, onCancel }: ConsentProps): ReactNode {
  const preview = useSharingPreview(data, requestId);
  const [selected, select] = useState<AgentChoice>();
  const isCurrent = useScreenLifetime();
  const title = 'Share an agent with exo';
  const read = pageRead(preview, `${data.scope}:sharing:${requestId}`);

  if (preview.kind === 'failed') {
    return (
      <WorkspacePage
        title={title}
        actions={[{ kind: 'local', label: 'Close request', onAction: onCancel }]}
        alert={{
          title: 'Unable to verify sharing request',
          tone: 'negative',
          message: problemMessage(preview.problem),
          action: { kind: 'local', label: 'Try again', onAction: preview.retry, isDisabled: preview.isRetrying },
        }}
        body={{
          kind: 'single',
          surface: readingSurface({
            sections: [{ body: 'For an expired or already used request, start a new connection from exo.' }],
          }),
        }}
      />
    );
  }

  if (preview.kind === 'pending') {
    return (
      <WorkspacePage
        title={title}
        read={read}
        body={{ kind: 'single', surface: detailsSurface({ fields: [], placeholderRows: 4 }) }}
      />
    );
  }

  const request = preview.value;
  const fields = [
    detailItems.text('Application', new URL(request.redirectUri).origin),
    detailItems.copyId('exo workspace', request.exoWorkspaceId),
    detailItems.text('mechane workspace', data.workspace.name),
    detailItems.timestamp('Approve before', DateTime.toEpochMillis(request.expiresAt), consoleTimestampOptions),
  ];

  if (data.workspace.role !== MembershipRole.Owner) {
    return (
      <WorkspacePage
        title={title}
        read={read}
        actions={[{ kind: 'local', label: 'Cancel', onAction: onCancel }]}
        alert={{ title: 'Choose a mechane workspace you own to share an agent.', tone: 'warning' }}
        body={{ kind: 'single', surface: detailsSurface({ fields }) }}
      />
    );
  }

  async function approve({ routineIds, deploymentIds, durationDays }: Access): Promise<FormSubmitResult<Access>> {
    if (selected === undefined) {
      return { status: 'error', message: 'Choose an agent to share.' };
    }

    try {
      const result = await data.sharing.approve(
        {
          requestId,
          agentId: ManagedAgentId.make(selected.id),
          routineIds: routineIds.map((id) => RoutineId.make(id)),
          deploymentIds,
          durationDays: Number(durationDays),
        },
        request.redirectUri,
      );

      if (Result.isFailure(result)) {
        return {
          status: 'error',
          message: 'Sharing callback did not match the registered destination. Start a new connection from exo.',
        };
      }

      if (isCurrent()) {
        globalThis.location.replace(result.success.href);
      }

      return { status: 'ok' };
    } catch (failure) {
      return { status: 'error', message: problemMessage(failure) };
    }
  }

  return (
    <WorkspacePage
      title={title}
      read={read}
      body={{
        kind: 'single',
        surface: formSurface<Access>({
          recordKey: selected?.id,
          initialValue: initialAccess,
          onSubmit: approve,
          submitLabel: 'Share read-only access',
          pendingLabel: 'Sharing…',
          isDisabled: selected === undefined,
          onCancel,
          children: ({ values, setFieldValue, isSubmitting }) => (
            <Stack>
              <Details items={fields} />
              {selected === undefined ? (
                <Stack>
                  <Subheading>Select an agent</Subheading>
                  <ShareAgentPicker data={data} select={select} />
                </Stack>
              ) : (
                <Stack key={selected.id}>
                  <Row>
                    <Subheading>{selected.name}</Subheading>
                    <Button type="button" onClick={() => select(undefined)} disabled={isSubmitting}>
                      Change agent
                    </Button>
                  </Row>
                  <Muted>
                    exo can read this agent’s identity and the schedules and recent run receipts you select. Leave both
                    lists empty to share only the identity. You can revoke access in Settings.
                  </Muted>
                  <SharedRoutinePicker
                    data={data}
                    agentId={selected.id}
                    selected={values.routineIds}
                    onChange={(ids) => setFieldValue('routineIds', ids)}
                    disabled={isSubmitting}
                  />
                  <SharedDeploymentPicker
                    data={data}
                    agentId={selected.id}
                    selected={values.deploymentIds}
                    onChange={(ids) => setFieldValue('deploymentIds', ids)}
                    disabled={isSubmitting}
                  />
                  <FormField.Select
                    name="durationDays"
                    label="Access duration"
                    placeholder="Choose a duration"
                    items={durationOptions}
                    required
                  />
                </Stack>
              )}
            </Stack>
          ),
        }),
      }}
    />
  );
}
