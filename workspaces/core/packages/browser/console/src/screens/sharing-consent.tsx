import { Button, Muted, Row, Stack, Subheading } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import { Field, FormStatus, SelectControl } from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import { UnsafeSkeleton } from '@mechane-ai/elements/unsafe';
import type { ConsoleData } from '@mechane/console-data';
import { ConsoleTimestamp } from '@mechane/console-views';
import { MembershipRole, SharingGrantDays } from '@mechane/protocol';
import { ManagedAgentId, RoutineId } from '@mechane/records';
import { Result } from 'effect';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useSharingPreview } from '../reads.ts';
import { ResourceView } from '../resource.tsx';
import { ShareAgentPicker, SharedDeploymentPicker, SharedRoutinePicker } from './sharing-selection.tsx';

const durationOptions = [
  { value: String(SharingGrantDays.Default), label: '30 days' },
  { value: String(SharingGrantDays.OneYear), label: '1 year (365 days)' },
  { value: String(SharingGrantDays.Maximum), label: '3 years (1,095 days)' },
];

type ConsentProps = { readonly data: ConsoleData; readonly requestId: string; readonly onCancel: () => void };
type AgentChoice = { readonly id: string; readonly name: string };

export function SharingConsent({ data, requestId, onCancel }: ConsentProps): ReactNode {
  const preview = useSharingPreview(data, requestId);
  const [selected, select] = useState<AgentChoice>();

  return (
    <WorkspacePage
      title="Share an agent with exo"
      body={{
        kind: 'single',
        bleed: 'reading',
        surface: (
          <>
            <ResourceView
              state={preview}
              label="Verifying sharing request"
              placeholder={
                <UnsafeSkeleton reason="Reserves sharing request details height while verifying" width={196} />
              }
            >
              {(request, notice) => (
                <Stack>
                  {notice}
                  <Details
                    items={[
                      { label: 'Application', value: new URL(request.redirectUri).origin },
                      { label: 'exo workspace', value: request.exoWorkspaceId },
                      { label: 'Mechane workspace', value: data.workspace.name },
                      { label: 'Approve before', value: <ConsoleTimestamp value={request.expiresAt} /> },
                    ]}
                  />
                  {data.workspace.role === MembershipRole.Owner ? (
                    selected === undefined ? (
                      <Stack>
                        <Subheading>Select an agent</Subheading>
                        <ShareAgentPicker data={data} select={select} />
                        <Button onClick={onCancel}>Cancel</Button>
                      </Stack>
                    ) : (
                      <ApproveSelection
                        key={selected.id}
                        data={data}
                        requestId={requestId}
                        onCancel={onCancel}
                        selected={selected}
                        redirectUri={request.redirectUri}
                        changeAgent={() => select(undefined)}
                      />
                    )
                  ) : (
                    <Stack>
                      <Muted>Choose a Mechane workspace you own to share an agent.</Muted>
                      <Button onClick={onCancel}>Cancel</Button>
                    </Stack>
                  )}
                </Stack>
              )}
            </ResourceView>
            {preview.kind === 'failed' && (
              <Stack>
                <Muted>For an expired or already used request, start a new connection from exo.</Muted>
                <Button onClick={onCancel}>Close request</Button>
              </Stack>
            )}
          </>
        ),
      }}
    />
  );
}

function ApproveSelection({
  data,
  requestId,
  onCancel,
  selected,
  redirectUri,
  changeAgent,
}: ConsentProps & {
  readonly selected: AgentChoice;
  readonly redirectUri: string;
  readonly changeAgent: () => void;
}): ReactNode {
  const [routineIds, setRoutines] = useState<ReadonlyArray<string>>([]);
  const [deploymentIds, setDeployments] = useState<ReadonlyArray<string>>([]);
  const [durationDays, setDurationDays] = useState<number>(SharingGrantDays.Default);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;

  function approve(): void {
    command.run(
      'approve',
      () =>
        data.sharing.approve(
          {
            requestId,
            agentId: ManagedAgentId.make(selected.id),
            routineIds: routineIds.map((id) => RoutineId.make(id)),
            deploymentIds,
            durationDays,
          },
          redirectUri,
        ),
      (result) => {
        if (Result.isFailure(result)) {
          toast.error({
            title: 'Sharing callback did not match the registered destination',
            description: 'Start a new connection from exo.',
          });

          return;
        }

        globalThis.location.replace(result.success.href);
      },
    );
  }

  return (
    <Stack>
      <Row>
        <Subheading>{selected.name}</Subheading>
        <Button onClick={changeAgent} disabled={isPending}>
          Change agent
        </Button>
      </Row>
      <Muted>
        exo can read this agent’s identity and the schedules and recent run receipts you select. Leave both lists empty
        to share only the identity. You can revoke access in Settings.
      </Muted>
      <SharedRoutinePicker
        data={data}
        agentId={selected.id}
        selected={routineIds}
        onChange={setRoutines}
        disabled={isPending}
      />
      <SharedDeploymentPicker
        data={data}
        agentId={selected.id}
        selected={deploymentIds}
        onChange={setDeployments}
        disabled={isPending}
      />
      <Field.Root name="durationDays" disabled={isPending}>
        <Field.Label>Access duration</Field.Label>
        <SelectControl
          label="Access duration"
          placeholder="Choose a duration"
          value={String(durationDays)}
          items={durationOptions}
          onValueChange={(value) => {
            if (value !== null) {
              setDurationDays(Number(value));
            }
          }}
          disabled={isPending}
          required
        />
      </Field.Root>
      {command.error !== undefined && <FormStatus status="error" message={command.error} />}
      <Row>
        <Button onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
        <Button variant="solid" isPending={isPending} pendingLabel="Sharing…" onClick={approve}>
          Share read-only access
        </Button>
      </Row>
    </Stack>
  );
}
