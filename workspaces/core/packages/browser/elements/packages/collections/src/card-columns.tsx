import * as stylex from '@stylexjs/stylex';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { accessibility } from '../../foundations/src/accessibility.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { defaultLabels } from './card-columns-model.ts';
import type {
  CardColumn,
  CardColumnsLabels,
  CardColumnsStatus,
  CardMoveDetails,
  CardSummary,
} from './card-columns-model.ts';
import { ColumnCard } from './column-card.tsx';

const COLUMN_BASIS = 'min(100%, 256px)';
const BOUNDED_COLUMN_HEIGHT = 'min(70vh, 640px)';
const PLACEHOLDER_LINES = 3;
const MISSING_COUNT = '—';

const styles = stylex.create({
  board: {
    'display': 'flex',
    'alignItems': 'stretch',
    'gap': spacing.md,
    'minWidth': 0,
    'maxWidth': '100%',
    'overflowX': 'auto',
    'overscrollBehaviorX': 'contain',
    'outlineStyle': 'none',
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  natural: {},
  fill: { height: '100%' },
  column: {
    display: 'flex',
    flexDirection: 'column',
    flex: `1 0 ${COLUMN_BASIS}`,
    gap: spacing.sm,
    minWidth: 0,
    boxSizing: 'border-box',
    padding: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.canvas,
  },
  columnNatural: {},
  columnFill: { minHeight: 0 },
  header: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minWidth: 0,
    paddingInline: spacing.xs,
  },
  heading: {
    minWidth: 0,
    margin: 0,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.mediumWeight,
    color: colors.ink,
    overflowWrap: 'anywhere',
  },
  count: {
    flexShrink: 0,
    color: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    fontVariantNumeric: 'tabular-nums',
  },
  scroll: {
    'display': 'flex',
    'flexDirection': 'column',
    'minWidth': 0,
    'overflowY': 'auto',
    'overscrollBehaviorY': 'contain',
    'outlineStyle': 'none',
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  bounded: { maxHeight: BOUNDED_COLUMN_HEIGHT },
  scrollFill: { flex: '1 1 0', minHeight: 0 },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.sm,
    minWidth: 0,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  note: {
    margin: 0,
    paddingBlock: spacing.md,
    paddingInline: spacing.xs,
    color: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    overflowWrap: 'anywhere',
  },
  failed: { color: colors.danger },
});

type ColumnHeight = 'bounded' | 'fill';

const columnHeights = { bounded: styles.bounded, fill: styles.scrollFill } satisfies Record<
  ColumnHeight,
  stylex.StyleXStyles
>;

const columnFrames = { bounded: styles.columnNatural, fill: styles.columnFill } satisfies Record<
  ColumnHeight,
  stylex.StyleXStyles
>;

const boardHeights = { bounded: styles.natural, fill: styles.fill } satisfies Record<ColumnHeight, stylex.StyleXStyles>;

export type CardColumnsProps<Item> = {
  /** Names the whole board, such as "Tasks by state". */
  readonly label: string;
  /** The columns in display order, each with its records in display order. The application filters and sorts. */
  readonly columns: ReadonlyArray<CardColumn<Item>>;
  readonly getCardId: (item: Item) => string;
  /** Maps a record onto what its card shows. */
  readonly getCard: (item: Item) => CardSummary;
  /** Formats each column's count. */
  readonly locale: string;
  /**
   * Reports the request to move a card to another column. Leave it out for a read-only board, which draws no move
   * controls. The application changes the record and supplies the new columns.
   */
  readonly onMoveCard?: ((details: CardMoveDetails<Item>) => void) | undefined;
  /** `bounded` caps each column's height and scrolls its cards. `fill` takes the height of the parent. */
  readonly columnHeight?: ColumnHeight;
  readonly status?: CardColumnsStatus;
  readonly labels?: Partial<CardColumnsLabels> | undefined;
};

type ColumnProps<Item> = Pick<CardColumnsProps<Item>, 'locale' | 'getCardId' | 'getCard' | 'onMoveCard'> & {
  readonly column: CardColumn<Item>;
  readonly columns: ReadonlyArray<CardColumn<Item>>;
  readonly status: CardColumnsStatus;
  readonly words: CardColumnsLabels;
  readonly columnHeight: ColumnHeight;
};

type ColumnBodyProps<Item> = Pick<ColumnProps<Item>, 'column' | 'status' | 'words'> & { readonly children: ReactNode };

function ColumnBody<Item>({ column, status, words, children }: ColumnBodyProps<Item>): ReactNode {
  if (column.items.length > 0) {
    return <ul {...stylex.props(styles.list)}>{children}</ul>;
  }

  if (status === 'pending') {
    return (
      <div role="status" {...stylex.props(styles.note)}>
        <span {...stylex.props(accessibility.hidden)}>{words.loading}</span>
        <SkeletonText lines={PLACEHOLDER_LINES} />
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <p role="alert" {...stylex.props(styles.note, styles.failed)}>
        {words.failed}
      </p>
    );
  }

  return <p {...stylex.props(styles.note)}>{column.empty ?? words.empty}</p>;
}

type CountTextProps = { readonly count: number; readonly isAvailable: boolean; readonly locale: string };

/** A column that has not loaded shows a dash, never a zero. */
function countText({ count, isAvailable, locale }: CountTextProps): string {
  if (!isAvailable) {
    return MISSING_COUNT;
  }

  return new Intl.NumberFormat(locale).format(count);
}

type DestinationsProps = {
  readonly columns: ReadonlyArray<{ readonly id: string; readonly title: string }>;
  readonly fromColumnId: string;
  readonly summary: CardSummary;
  readonly isMovable: boolean;
};

/** The columns a card may move to: none on a read-only board, otherwise the card's own list or every other column. */
function moveDestinations({ columns, fromColumnId, summary, isMovable }: DestinationsProps) {
  if (!isMovable) {
    return [];
  }

  const { moveTargets } = summary;

  return columns.filter((target) => {
    if (target.id === fromColumnId) {
      return false;
    }

    return moveTargets === undefined || moveTargets.includes(target.id);
  });
}

function CardColumnView<Item>({
  column,
  columns,
  status,
  words,
  columnHeight,
  locale,
  getCardId,
  getCard,
  onMoveCard,
}: ColumnProps<Item>): ReactNode {
  const headingId = useId();
  const scroll = useScrollTabIndex<HTMLDivElement>();
  const isAvailable = column.items.length > 0 || status === 'ready';
  const count = countText({ count: column.items.length, isAvailable, locale });

  return (
    <div {...stylex.props(styles.column, columnFrames[columnHeight])}>
      <div {...stylex.props(styles.header)}>
        <h3 id={headingId} {...stylex.props(styles.heading)}>
          {column.title}
        </h3>
        <span {...stylex.props(styles.count)}>{count}</span>
      </div>
      <div
        ref={scroll.ref}
        role="region"
        aria-labelledby={headingId}
        tabIndex={scroll.tabIndex}
        {...stylex.props(styles.scroll, columnHeights[columnHeight])}
      >
        <ColumnBody column={column} status={status} words={words}>
          {column.items.map((item) => {
            const summary = getCard(item);

            const destinations = moveDestinations({
              columns,
              fromColumnId: column.id,
              summary,
              isMovable: onMoveCard !== undefined,
            });

            return (
              <ColumnCard
                key={getCardId(item)}
                summary={summary}
                destinations={destinations}
                labels={words}
                onMove={(toColumnId) => onMoveCard?.({ item, fromColumnId: column.id, toColumnId })}
              />
            );
          })}
        </ColumnBody>
      </div>
    </div>
  );
}

/**
 * Cards in named columns, such as work by state, with an optional keyboard-accessible move menu on each card. The
 * application owns the records, their order, who may move a card and the result of a move. Use `DataTable` to compare
 * records across shared columns.
 */
export function CardColumns<Item>({
  label,
  columns,
  status = 'ready',
  columnHeight = 'bounded',
  labels,
  ...columnProps
}: CardColumnsProps<Item>): ReactNode {
  const scroll = useScrollTabIndex<HTMLDivElement>();
  const words = { ...defaultLabels, ...labels };

  return (
    <div
      ref={scroll.ref}
      role="region"
      aria-label={label}
      aria-busy={status === 'pending'}
      tabIndex={scroll.tabIndex}
      {...stylex.props(styles.board, boardHeights[columnHeight])}
    >
      {columns.map((column) => (
        <CardColumnView
          key={column.id}
          {...columnProps}
          column={column}
          columns={columns}
          status={status}
          words={words}
          columnHeight={columnHeight}
        />
      ))}
    </div>
  );
}
