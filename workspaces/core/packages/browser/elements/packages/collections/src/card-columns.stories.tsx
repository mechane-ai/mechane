import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Avatar, Badge, Button, Muted, Stack } from '../../core/src/index.ts';
import type { CardColumn, CardMoveDetails, CardSummary } from './card-columns-model.ts';
import { CardColumns } from './card-columns.tsx';
import { Timestamp } from './timestamp.tsx';

const LOCALE = 'en-US';
const MANY_CARDS = 24;

type TaskState = 'waiting' | 'ready' | 'claimed' | 'blocked' | 'completed' | 'failed' | 'canceled';
type Tone = 'neutral' | 'positive' | 'warning' | 'negative';

type Task = {
  readonly id: string;
  readonly title: string;
  readonly state: TaskState;
  readonly owner: string | null;
  readonly updated: string;
  readonly updatedLabel: string;
};

const stateTitles: Record<TaskState, string> = {
  waiting: 'Waiting',
  ready: 'Ready',
  claimed: 'Claimed',
  blocked: 'Blocked',
  completed: 'Completed',
  failed: 'Failed',
  canceled: 'Canceled',
};

const stateTones: Record<TaskState, Tone> = {
  waiting: 'neutral',
  ready: 'neutral',
  claimed: 'warning',
  blocked: 'warning',
  completed: 'positive',
  failed: 'negative',
  canceled: 'neutral',
};

const states: ReadonlyArray<TaskState> = ['waiting', 'ready', 'claimed', 'blocked', 'completed', 'failed', 'canceled'];

const tasks: ReadonlyArray<Task> = [
  {
    id: 'task-1',
    title: 'Summarize the synthetic evaluation run',
    state: 'ready',
    owner: null,
    updated: '2026-11-04T17:24:16.000Z',
    updatedLabel: 'Nov 4, 5:24 PM',
  },
  {
    id: 'task-2',
    title: 'Compare two synthetic checkpoints on the held-out set',
    state: 'claimed',
    owner: 'Ada Example',
    updated: '2026-11-04T16:02:00.000Z',
    updatedLabel: 'Nov 4, 4:02 PM',
  },
  {
    id: 'task-3',
    title: 'Write the release checklist',
    state: 'claimed',
    owner: 'Sam Sample',
    updated: '2026-11-04T15:40:00.000Z',
    updatedLabel: 'Nov 4, 3:40 PM',
  },
  {
    id: 'task-4',
    title: 'Review the synthetic data card',
    state: 'completed',
    owner: 'Ada Example',
    updated: '2026-11-03T11:15:00.000Z',
    updatedLabel: 'Nov 3, 11:15 AM',
  },
  {
    id: 'task-5',
    title: 'Wait for the nightly synthetic export',
    state: 'waiting',
    owner: null,
    updated: '2026-11-03T09:00:00.000Z',
    updatedLabel: 'Nov 3, 9:00 AM',
  },
  {
    id: 'task-6',
    title: 'Publish the benchmark notes',
    state: 'blocked',
    owner: 'Sam Sample',
    updated: '2026-11-02T18:30:00.000Z',
    updatedLabel: 'Nov 2, 6:30 PM',
  },
  {
    id: 'task-7',
    title: 'Retry the failed synthetic import',
    state: 'failed',
    owner: 'Ada Example',
    updated: '2026-11-02T12:00:00.000Z',
    updatedLabel: 'Nov 2, 12:00 PM',
  },
  {
    id: 'task-8',
    title: 'Drop the superseded plan',
    state: 'canceled',
    owner: null,
    updated: '2026-11-01T08:45:00.000Z',
    updatedLabel: 'Nov 1, 8:45 AM',
  },
];

const claimedTask: Task = {
  id: 'task-claimed',
  title: 'Compare two synthetic checkpoints',
  state: 'claimed',
  owner: 'Ada Example',
  updated: '2026-11-04T16:02:00.000Z',
  updatedLabel: 'Nov 4, 4:02 PM',
};

function initials(name: string): string {
  return name
    .split(' ')
    .map((part) => part.slice(0, 1))
    .join('');
}

function describeTask(task: Task): CardSummary {
  return {
    title: task.title,
    leading: task.owner === null ? undefined : <Avatar size="sm" label={task.owner} fallback={initials(task.owner)} />,
    status: <Badge tone={stateTones[task.state]}>{stateTitles[task.state]}</Badge>,
    meta: (
      <>
        <span>{task.owner ?? 'Unassigned'}</span>
        <Timestamp dateTime={task.updated} label={task.updatedLabel} title={task.updated} />
      </>
    ),
  };
}

function moved({ task, id, state }: { readonly task: Task; readonly id: string; readonly state: TaskState }): Task {
  if (task.id !== id) {
    return task;
  }

  return { ...task, state };
}

function columnsFor({
  shownStates,
  records,
}: {
  readonly shownStates: ReadonlyArray<TaskState>;
  readonly records: ReadonlyArray<Task>;
}): ReadonlyArray<CardColumn<Task>> {
  return shownStates.map((state) => ({
    id: state,
    title: stateTitles[state],
    items: records.filter((task) => task.state === state),
  }));
}

const threeStates: ReadonlyArray<TaskState> = ['ready', 'claimed', 'completed'];

type BoardProps = { readonly shownStates: ReadonlyArray<TaskState>; readonly initial: ReadonlyArray<Task> };

function MovableBoard({ shownStates, initial }: BoardProps): ReactNode {
  const [records, setRecords] = useState(initial);
  const [request, setRequest] = useState('No move requested');

  function moveTask({ item, fromColumnId, toColumnId }: CardMoveDetails<Task>): void {
    setRequest(`Move requested: ${item.title}, ${fromColumnId} to ${toColumnId}`);

    const state = states.find((candidate) => candidate === toColumnId);

    if (state === undefined) {
      return;
    }

    setRecords((current) => current.map((task) => moved({ task, id: item.id, state })));
  }

  return (
    <Stack isCompact>
      <CardColumns
        label="Tasks by state"
        locale={LOCALE}
        columns={columnsFor({ shownStates, records })}
        getCardId={(task) => task.id}
        getCard={describeTask}
        onMoveCard={moveTask}
      />
      <Muted role="status">{request}</Muted>
    </Stack>
  );
}

const meta = {
  title: 'Collections/CardColumns',
  component: CardColumns,
  parameters: {
    docs: {
      description: {
        component:
          "Supported. CardColumns shows records as cards in named columns, such as tasks by state (a kanban board). Each column has a title, a formatted count and its cards in the supplied order. A card shows a title, an optional owner mark, a status, quiet metadata such as a Timestamp, and the record's own actions. Supplying onMoveCard adds a move menu to each card; choosing a column reports the card, its column and the destination. Menu items are reachable by keyboard, and there is no drag and drop. A card's moveTargets limits the destinations its menu offers. Columns scroll sideways when they do not fit, and each column scrolls its cards inside a bounded height. The application owns the records, their order, who may move a card, the result of a move and its errors; a move changes nothing until the application supplies new columns. Pass status for a pending or failed read, so an unloaded column never looks empty. Use DataTable to compare records across shared columns, and Timeline for events in time order.",
      },
    },
  },
} satisfies Meta<typeof CardColumns>;

export default meta;
type Story = StoryObj;

export const Moving: Story = { render: () => <MovableBoard shownStates={threeStates} initial={tasks} /> };

export const TaskStates: Story = { render: () => <MovableBoard shownStates={states} initial={tasks} /> };

export const RestrictedMoves: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      columns={columnsFor({ shownStates: threeStates, records: tasks })}
      getCardId={(task) => task.id}
      getCard={(task) => ({
        ...describeTask(task),
        moveTargets: task.state === 'completed' ? [] : ['completed'],
        actions: (
          <Button density="compact" variant="outline">
            Open
          </Button>
        ),
      })}
      onMoveCard={() => undefined}
    />
  ),
};

export const ReadOnly: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      columns={columnsFor({ shownStates: threeStates, records: tasks })}
      getCardId={(task) => task.id}
      getCard={describeTask}
    />
  ),
};

export const EmptyColumns: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      columns={[
        ...columnsFor({ shownStates: ['ready'], records: tasks }),
        { id: 'claimed', title: 'Claimed', items: [] },
        { id: 'completed', title: 'Completed', items: [], empty: 'Nothing has finished yet' },
      ]}
      getCardId={(task) => task.id}
      getCard={describeTask}
      onMoveCard={() => undefined}
    />
  ),
};

export const ManyCards: Story = {
  render: () => {
    const crowded = Array.from({ length: MANY_CARDS }, (_, index) => ({
      ...claimedTask,
      id: `crowded-${index}`,
      title: `Synthetic task ${index + 1}`,
    }));

    return (
      <CardColumns
        label="Tasks by state"
        locale={LOCALE}
        columns={[
          ...columnsFor({ shownStates: ['ready'], records: tasks }),
          { id: 'claimed', title: 'Claimed', items: crowded },
        ]}
        getCardId={(task) => task.id}
        getCard={describeTask}
        onMoveCard={() => undefined}
      />
    );
  },
};

export const Pending: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      status="pending"
      columns={threeStates.map((state) => ({ id: state, title: stateTitles[state], items: [] }))}
      getCardId={(task: Task) => task.id}
      getCard={describeTask}
    />
  ),
};

export const Failed: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      status="failed"
      columns={threeStates.map((state) => ({ id: state, title: stateTitles[state], items: [] }))}
      getCardId={(task: Task) => task.id}
      getCard={describeTask}
    />
  ),
};

export const RefreshingKeepsCards: Story = {
  render: () => (
    <CardColumns
      label="Tasks by state"
      locale={LOCALE}
      status="pending"
      columns={columnsFor({ shownStates: threeStates, records: tasks })}
      getCardId={(task) => task.id}
      getCard={describeTask}
      onMoveCard={() => undefined}
    />
  ),
};

export const NarrowWidth: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => <MovableBoard shownStates={states} initial={tasks} />,
};

export const FillsParentHeight: Story = {
  render: () => (
    <div style={{ height: 360 }}>
      <CardColumns
        label="Tasks by state"
        locale={LOCALE}
        columnHeight="fill"
        columns={columnsFor({ shownStates: threeStates, records: tasks })}
        getCardId={(task) => task.id}
        getCard={describeTask}
        onMoveCard={() => undefined}
      />
    </div>
  ),
};
