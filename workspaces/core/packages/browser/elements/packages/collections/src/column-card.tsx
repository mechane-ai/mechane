import * as stylex from '@stylexjs/stylex';
import { ArrowRightLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton, TextLink } from '../../core/src/index.ts';
import { colors, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { Menu } from '../../overlays/src/index.ts';
import type { CardColumnsLabels, CardSummary } from './card-columns-model.ts';

const styles = stylex.create({
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.sm,
    minWidth: 0,
    boxSizing: 'border-box',
    padding: spacing.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    WebkitFontSmoothing: 'antialiased',
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.regularWeight,
  },
  header: { display: 'flex', alignItems: 'flex-start', gap: spacing.sm, minWidth: 0 },
  leading: { display: 'inline-flex', flexShrink: 0 },
  title: { flex: '1 1 0', minWidth: 0, fontWeight: typography.mediumWeight, overflowWrap: 'anywhere' },
  move: { flexShrink: 0 },
  status: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.xxs,
    minWidth: 0,
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
});

type Destination = { readonly id: string; readonly title: string };

type ColumnCardProps = {
  readonly summary: CardSummary;
  readonly destinations: ReadonlyArray<Destination>;
  readonly labels: CardColumnsLabels;
  readonly onMove: (toColumnId: string) => void;
};

type MoveMenuProps = Omit<ColumnCardProps, 'summary'> & { readonly title: string };

function MoveMenu({ title, destinations, labels, onMove }: MoveMenuProps): ReactNode {
  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <IconButton variant="ghost" density="compact" aria-label={`${labels.moveCard} ${title}`}>
            <ArrowRightLeft size={14} />
          </IconButton>
        }
      />
      <Menu.Popup align="end">
        <Menu.Group>
          <Menu.GroupLabel>{labels.moveTo}</Menu.GroupLabel>
          {destinations.map((destination) => (
            <Menu.Item key={destination.id} onSelect={() => onMove(destination.id)}>
              {destination.title}
            </Menu.Item>
          ))}
        </Menu.Group>
      </Menu.Popup>
    </Menu.Root>
  );
}

function CardTitle({ title, href }: Pick<CardSummary, 'title' | 'href'>): ReactNode {
  if (href === undefined) {
    return title;
  }

  return <TextLink href={href}>{title}</TextLink>;
}

/** One card in a column. The move menu lists the supplied destinations and reports the choice. */
export function ColumnCard({ summary, destinations, labels, onMove }: ColumnCardProps): ReactNode {
  const hasMove = destinations.length > 0;
  const hasStatus = summary.status !== undefined && summary.status !== null;
  const hasMeta = summary.meta !== undefined && summary.meta !== null;
  const hasActions = summary.actions !== undefined && summary.actions !== null;

  return (
    <li {...stylex.props(styles.card)}>
      <div {...stylex.props(styles.header)}>
        {summary.leading !== undefined && <span {...stylex.props(styles.leading)}>{summary.leading}</span>}
        <span {...stylex.props(styles.title)}>
          <CardTitle title={summary.title} href={summary.href} />
        </span>
        {hasMove && (
          <span {...stylex.props(styles.move)}>
            <MoveMenu title={summary.title} destinations={destinations} labels={labels} onMove={onMove} />
          </span>
        )}
      </div>
      {hasStatus && <div {...stylex.props(styles.status)}>{summary.status}</div>}
      {hasMeta && <div {...stylex.props(styles.meta)}>{summary.meta}</div>}
      {hasActions && <div {...stylex.props(styles.actions)}>{summary.actions}</div>}
    </li>
  );
}
