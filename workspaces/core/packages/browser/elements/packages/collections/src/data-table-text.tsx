import * as stylex from '@stylexjs/stylex';
import { Children } from 'react';
import type { ReactNode } from 'react';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { tableStyles as styles } from './data-table-styles.ts';
import { useTableCellAlign } from './table-cell-align.ts';

export type DataTableTextProps = {
  readonly children: string;
  readonly secondary?: string | undefined;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  /** Renders the primary value in monospace with tabular numerals and single-line ellipsis truncation. */
  readonly isMono?: boolean | undefined;
};

export type DataTableTextPlaceholderProps = { readonly leading?: ReactNode; readonly isSecondary?: boolean };

function TextCellLayout({
  children,
  leading,
  isDecorative = false,
}: {
  readonly children: ReactNode;
  readonly leading?: ReactNode;
  readonly isDecorative?: boolean;
}): ReactNode {
  const hasLeading = Children.toArray(leading).length > 0;

  return (
    <span aria-hidden={isDecorative || undefined} inert={isDecorative || undefined} {...stylex.props(styles.textRow)}>
      {hasLeading && (
        <span aria-hidden {...stylex.props(styles.adornment)}>
          {leading}
        </span>
      )}
      <span {...stylex.props(styles.textColumn)}>{children}</span>
    </span>
  );
}

const primaryRowAlignStyles = { start: null, end: styles.primaryRowEnd } as const;
const secondaryAlignStyles = { start: null, end: styles.secondaryEnd } as const;

export function DataTableText({
  children,
  secondary,
  leading,
  trailing,
  isMono = false,
}: DataTableTextProps): ReactNode {
  const align = useTableCellAlign();
  const hasTrailing = Children.toArray(trailing).length > 0;

  return (
    <TextCellLayout leading={leading}>
      <span {...stylex.props(styles.primaryRow, primaryRowAlignStyles[align])}>
        <span
          data-record-text
          data-mechane-table-primary=""
          title={typeof children === 'string' ? children : undefined}
          {...stylex.props(styles.text, styles.primaryText, styles.truncated, isMono && styles.mono)}
        >
          {children}
        </span>
        {hasTrailing && <span {...stylex.props(styles.adornment)}>{trailing}</span>}
      </span>
      {secondary !== undefined && (
        <span
          data-mechane-table-secondary=""
          title={secondary}
          {...stylex.props(styles.text, styles.truncated, styles.secondaryText, secondaryAlignStyles[align])}
        >
          {secondary}
        </span>
      )}
    </TextCellLayout>
  );
}

export function DataTableTextPlaceholder({ leading, isSecondary = false }: DataTableTextPlaceholderProps): ReactNode {
  const align = useTableCellAlign();

  return (
    <TextCellLayout leading={leading} isDecorative>
      <span {...stylex.props(styles.text)}>
        <SkeletonText width="70%" />
      </span>
      {isSecondary && (
        <span {...stylex.props(styles.text, styles.secondaryText, secondaryAlignStyles[align])}>
          <SkeletonText width="45%" />
        </span>
      )}
    </TextCellLayout>
  );
}
