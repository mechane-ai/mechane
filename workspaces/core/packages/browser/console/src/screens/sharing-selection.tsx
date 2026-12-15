import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { Checkbox, Field, Fieldset } from '@mechane-ai/elements/forms';
import type { ConsoleData } from '@mechane/console-data';
import { SessionPagination } from '@mechane/console-views';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedAgents, useManagedDeployments } from '../managed-reads.ts';
import { ResourceView } from '../resource.tsx';
import { useRoutines } from '../routine-reads.ts';

const MAX_SELECTION_COUNT = 100;

type AgentChoice = { readonly id: string; readonly name: string };
type Choice = AgentChoice & { readonly detail: string };

function usePages() {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);

  return {
    cursor: pages.at(-1) ?? null,
    previous: pages.length === 0 ? undefined : () => setPages(pages.slice(0, -1)),
    next: (cursor: string | null) => (cursor === null ? undefined : () => setPages([...pages, cursor])),
  };
}

export function ShareAgentPicker({
  data,
  select,
}: {
  readonly data: ConsoleData;
  readonly select: (agent: AgentChoice) => void;
}): ReactNode {
  const page = usePages();
  const request = useMemo(() => data.reads.agents(page.cursor), [data, page.cursor]);
  const agents = useManagedAgents(data, request);

  return (
    <ResourceView
      state={agents}
      label="Loading agents"
      placeholder={<DetailsPlaceholder rows={3} orientation="vertical" label="Loading agents" />}
    >
      {(result, notice) => (
        <Stack>
          {notice}
          {result.items.length === 0 && <Muted>No available agents on this page.</Muted>}
          {result.items.map((item) => (
            <Button
              type="button"
              key={item.id}
              onClick={() => select({ id: item.id, name: item.name === '' ? item.id : item.name })}
            >
              {item.name === '' ? item.id : item.name}
            </Button>
          ))}
          <SessionPagination onPrevious={page.previous} onNext={page.next(result.next)} />
        </Stack>
      )}
    </ResourceView>
  );
}

type ChoiceProps = {
  readonly selected: ReadonlyArray<string>;
  readonly onChange: (ids: ReadonlyArray<string>) => void;
  readonly disabled: boolean;
};

type PickerProps = ChoiceProps & { readonly data: ConsoleData; readonly agentId: string };

function ShareChoices({
  items,
  selected,
  onChange,
  disabled,
  label,
}: ChoiceProps & { readonly items: ReadonlyArray<Choice>; readonly label: string }): ReactNode {
  return (
    <Fieldset.Root>
      <Fieldset.Legend>
        {label} ({selected.length} selected)
      </Fieldset.Legend>
      {selected.length >= MAX_SELECTION_COUNT && <Muted>The selection limit is {MAX_SELECTION_COUNT}.</Muted>}
      {items.length === 0 && <Muted>None on this page.</Muted>}
      {items.map((item) => (
        <Field.Root
          key={item.id}
          disabled={disabled || (selected.length >= MAX_SELECTION_COUNT && !selected.includes(item.id))}
        >
          <Field.Label>
            <Row>
              <Checkbox.Root
                name={item.id}
                disabled={disabled || (selected.length >= MAX_SELECTION_COUNT && !selected.includes(item.id))}
                checked={selected.includes(item.id)}
                onCheckedChange={(checked) =>
                  onChange(checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))
                }
              >
                <Checkbox.Indicator />
              </Checkbox.Root>
              {item.name === '' ? item.id : item.name}
            </Row>
          </Field.Label>
          <Field.Description>{item.detail}</Field.Description>
        </Field.Root>
      ))}
    </Fieldset.Root>
  );
}

export function SharedRoutinePicker({ data, agentId, ...props }: PickerProps): ReactNode {
  const page = usePages();
  const request = useMemo(() => data.reads.routines(agentId, page.cursor), [data, agentId, page.cursor]);
  const routines = useRoutines(data, request);

  return (
    <ResourceView
      state={routines}
      label="Loading routines"
      placeholder={<DetailsPlaceholder rows={3} orientation="vertical" label="Loading routines" />}
    >
      {(result, notice) => (
        <Stack isCompact>
          {notice}
          <ShareChoices
            {...props}
            label="Routines"
            items={result.items.map((item) => ({
              id: item.routineId,
              name: item.name,
              detail: `Existing session · every ${item.intervalMinutes} min${item.isPaused ? ' · paused' : ''}`,
            }))}
          />
          <SessionPagination onPrevious={page.previous} onNext={page.next(result.next)} />
        </Stack>
      )}
    </ResourceView>
  );
}

export function SharedDeploymentPicker({ data, agentId, ...props }: PickerProps): ReactNode {
  const page = usePages();
  const request = useMemo(() => data.reads.deployments({ agentId, page: page.cursor }), [data, agentId, page.cursor]);
  const deployments = useManagedDeployments(data, request);

  return (
    <ResourceView
      state={deployments}
      label="Loading deployments"
      placeholder={<DetailsPlaceholder rows={3} orientation="vertical" label="Loading deployments" />}
    >
      {(result, notice) => (
        <Stack isCompact>
          {notice}
          <ShareChoices
            {...props}
            label="Deployments"
            items={result.items.map((item) => ({
              id: item.id,
              name: item.name,
              detail: `Fresh session · ${item.schedule === null ? 'manual only' : `${item.schedule.expression} ${item.schedule.timezone}`}${item.status === 'paused' ? ' · paused' : ''}`,
            }))}
          />
          <SessionPagination onPrevious={page.previous} onNext={page.next(result.next)} />
        </Stack>
      )}
    </ResourceView>
  );
}
