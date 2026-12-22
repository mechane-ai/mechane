import { collectionSurface, detailItems, detailsSurface, tableColumns } from '@mechane-ai/elements/collections';
import { contentSurface } from '@mechane-ai/elements/content';
import type { PageRead, ReadState } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';
import type { ItemAction, RecordBack } from '@mechane-ai/elements/layout';
import type { Program, ProgramDetail, ProgramRevision, ProgramRunList } from '@mechane/protocol';
import { Option } from 'effect';
import type { ReactNode } from 'react';
import { consoleTimestampOptions } from '../record-time.ts';
import { programAccessSurface } from './program-access.ts';
import type { ProgramAccessProps } from './program-access.ts';
import { managedTime } from './timestamp.tsx';

type Link = { readonly href: string; readonly onNavigate: () => void };
type RevisionLink = (revision: string) => Link;
type Run = ProgramRunList['runs'][number];

const SHORT_HASH_LENGTH = 10;
const REVISION_WIDTH_PX = 164;

function shortHash(hash: string): string {
  return hash.slice(0, SHORT_HASH_LENGTH);
}

type ProgramLinkInput = { readonly program: string; readonly revision: string };
type ProgramListSurfaceInput = {
  readonly read: ReadState<ReadonlyArray<Program>>;
  readonly link: (target: ProgramLinkInput) => Link;
};

function programTarget({ name, activeRevision, headRevision }: Program): ProgramLinkInput {
  return { program: name, revision: Option.getOrUndefined(activeRevision) ?? headRevision };
}

export function programListSurface({ read, link }: ProgramListSurfaceInput) {
  return collectionSurface<Program>({
    read,
    caption: 'Recent programs',
    getRowId: (program) => program.name,
    rowAction: {
      kind: 'navigation',
      label: (program) => `Open ${program.name}`,
      href: (program) => link(programTarget(program)).href,
      onNavigate: (program) => link(programTarget(program)).onNavigate(),
    },
    columns: [
      tableColumns.primary({ id: 'name', label: 'Program', text: (program) => program.name }),
      tableColumns.status({
        id: 'status',
        label: 'Status',
        value: (program) => (Option.isSome(program.activeRevision) ? 'Active' : 'Disabled'),
        tone: (program) => (Option.isSome(program.activeRevision) ? 'positive' : 'neutral'),
      }),
      tableColumns.identifier({
        id: 'active',
        label: 'Active revision',
        value: (program) => Option.getOrUndefined(program.activeRevision),
        display: shortHash,
        fallback: 'None',
      }),
      tableColumns.identifier({
        id: 'head',
        label: 'Latest revision',
        value: (program) => program.headRevision,
        display: shortHash,
        isSecondary: true,
      }),
      tableColumns.timestamp({
        id: 'updated',
        label: 'Updated (UTC)',
        ms: (program) => Date.parse(program.updatedAt),
        isSecondary: true,
        ...consoleTimestampOptions,
      }),
    ],
    emptyTitle: 'No programs',
    emptyMessage: 'Use the mechane CLI to save a program for this agent.',
  });
}

function revisionAction(link: RevisionLink) {
  return {
    kind: 'navigation',
    label: ({ revision }) => `View source at ${shortHash(revision)}`,
    href: ({ revision }) => link(revision).href,
    onNavigate: ({ revision }) => link(revision).onNavigate(),
  } satisfies ItemAction<Pick<ProgramRevision, 'revision'>>;
}

type RevisionLabelInput = { readonly program: Program | undefined; readonly item: ProgramRevision };

function revisionLabel({ program, item }: RevisionLabelInput) {
  if (program === undefined) {
    return;
  }

  const active = item.revision === Option.getOrUndefined(program.activeRevision);

  if (item.revision === program.headRevision) {
    return active ? 'Active · Latest' : 'Latest';
  }

  return active ? 'Active' : undefined;
}

type RevisionHistoryInput = { readonly link: RevisionLink; readonly program: Program | undefined };

function revisionHistory({ link, program }: RevisionHistoryInput) {
  return collectionSurface<ProgramRevision, ProgramDetail>({
    caption: 'Recent revisions',
    data: ({ history }) => history,
    getRowId: (revision) => revision.revision,
    rowAction: revisionAction(link),
    columns: [
      tableColumns.primary({
        id: 'revision',
        label: 'Revision',
        width: REVISION_WIDTH_PX,
        text: (item) => shortHash(item.revision),
        secondary: (item) => revisionLabel({ program, item }),
      }),
      tableColumns.status({
        id: 'test',
        label: 'Test',
        value: (item) => (item.tested ? 'Passed' : 'No passing test'),
        tone: (item) => (item.tested ? 'positive' : 'neutral'),
      }),
      tableColumns.identifier({
        id: 'parent',
        label: 'Parent',
        value: (item) => Option.getOrUndefined(item.parentRevision),
        display: shortHash,
        fallback: 'Initial revision',
        isSecondary: true,
      }),
      tableColumns.timestamp({
        id: 'created',
        label: 'Saved (UTC)',
        ms: (item) => Date.parse(item.createdAt),
        ...consoleTimestampOptions,
      }),
    ],
  });
}

function runStatus(run: Run) {
  if (Option.isSome(run.error)) {
    return { label: 'Failed', tone: 'negative' } as const;
  }

  if (Option.isNone(run.finishedAt)) {
    return { label: 'Unfinished', tone: 'warning' } as const;
  }

  return { label: 'Completed', tone: 'positive' } as const;
}

function elapsed(run: Run) {
  return Option.isSome(run.finishedAt) ? Date.parse(run.finishedAt.value) - Date.parse(run.startedAt) : null;
}

function programRuns({ runs, link }: Pick<ProgramRecordProps, 'runs' | 'link'>) {
  const hasBatches = runs.data?.some((run) => Option.isSome(run.batchId));
  const batch = tableColumns.copyId<Run>({
    id: 'batch',
    label: 'Batch',
    value: (run) => Option.getOrUndefined(run.batchId),
    fallback: '—',
    display: shortHash,
    isSecondary: true,
  });

  return collectionSurface<Run>({
    read: runs,
    caption: 'Recent runs',
    emptyTitle: 'No runs yet',
    getRowId: (run) => JSON.stringify([run.mode, run.runId, Option.getOrNull(run.batchId)]),
    rowAction: revisionAction(link),
    columns: [
      tableColumns.primary({
        id: 'mode',
        label: 'Run',
        width: REVISION_WIDTH_PX,
        text: (run) => (run.mode === 'test' ? 'Test' : 'Live'),
        secondary: (run) => shortHash(run.revision),
      }),
      tableColumns.status({
        id: 'status',
        label: 'Status',
        value: (run) => runStatus(run).label,
        tone: (run) => runStatus(run).tone,
      }),
      tableColumns.timestamp({
        id: 'started',
        label: 'Started (UTC)',
        ms: (run) => Date.parse(run.startedAt),
        ...consoleTimestampOptions,
      }),
      tableColumns.duration({ id: 'duration', label: 'Duration', ms: elapsed, isSecondary: true }),
      tableColumns.copyId({
        id: 'run',
        label: 'Run ID',
        value: (run) => run.runId,
        display: shortHash,
        isSecondary: true,
      }),
      ...(hasBatches ? [batch] : []),
    ],
  });
}

type SourceDetailsInput = { readonly detail: ProgramDetail; readonly link: RevisionLink };
type ReferenceInput = { readonly label: string; readonly hash: string };

function sourceDetails({ detail: { program, revision }, link }: SourceDetailsInput) {
  function reference({ label, hash }: ReferenceInput) {
    const target = link(hash);

    return detailItems.link(label, shortHash(hash), target.href, target.onNavigate);
  }

  const fields = [
    detailItems.copyId('Revision', revision.revision, { display: shortHash }),
    detailItems.timestamp('Saved', revision.createdAt, managedTime),
    detailItems.status(
      'Test',
      revision.tested ? 'Passed' : 'No passing test',
      revision.tested ? 'positive' : 'neutral',
    ),
    Option.isSome(program.activeRevision)
      ? reference({ label: 'Active', hash: program.activeRevision.value })
      : detailItems.status('Program', 'Disabled', 'neutral'),
    reference({ label: 'Latest', hash: program.headRevision }),
    detailItems.copyId('SHA-256', revision.digest, { display: shortHash }),
    detailItems.text('Network', 'None'),
  ];

  if (!revision.tested) {
    const guidance = 'Run mechane program test with synthetic JSON input and the expected output.';

    fields.push(detailItems.text('Before activation', guidance));
  }

  return fields;
}

type ProgramTab = 'source' | 'history' | 'runs' | 'access';

type ProgramRecordProps = ProgramAccessProps & {
  readonly read: PageRead<ProgramDetail>;
  readonly back: RecordBack;
  readonly tab: ProgramTab;
  readonly onSelect: (tab: ProgramTab) => void;
  readonly link: RevisionLink;
  readonly runs: ReadState<ReadonlyArray<Run>>;
};

export function ProgramRecord(props: ProgramRecordProps): ReactNode {
  const { read, back, tab, onSelect, link } = props;

  return (
    <RecordPage
      read={read}
      back={back}
      title={({ program }) => program.name}
      body={{
        kind: 'tabs',
        label: 'Program details',
        selectedId: tab,
        onSelect,
        tabs: [
          {
            id: 'source',
            label: 'Source',
            body: {
              kind: 'single',
              surface: contentSurface<ProgramDetail>({
                kind: 'code',
                code: (detail) => detail.source,
                filename: ({ program }) => `${program.name}.js`,
                showLineNumbers: true,
                shouldWrap: true,
              }),
              properties: detailsSurface<ProgramDetail>({ fields: (detail) => sourceDetails({ detail, link }) }),
            },
          },
          {
            id: 'history',
            label: 'Recent revisions',
            body: { kind: 'single', surface: revisionHistory({ link, program: read.data?.program }) },
          },
          { id: 'runs', label: 'Recent runs', body: { kind: 'single', surface: programRuns(props) } },
          { id: 'access', label: 'Access', body: { kind: 'single', surface: programAccessSurface(props) } },
        ],
      }}
    />
  );
}
