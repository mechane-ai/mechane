import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { Badge, CopyValue, TextLink } from '../../core/src/index.ts';
import { spacing } from '../../foundations/src/tokens.stylex.ts';
import type { DataTableColumn } from './data-table-layout.tsx';
import { DataTableText } from './data-table-text.tsx';
import { Timestamp } from './timestamp.tsx';

const styles = stylex.create({
  copyRow: { display: 'inline-flex', alignItems: 'center', gap: spacing.xs, maxWidth: '100%', minWidth: 0 },
  copyText: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

type StatusTone = 'neutral' | 'positive' | 'warning' | 'negative';

type BaseColumnSpec = {
  readonly id: string;
  readonly label: string;
  readonly width?: number | undefined;
  readonly isSecondary?: boolean | undefined;
  readonly canSort?: false | undefined;
};

type PrimaryColumnSpec<Row> = BaseColumnSpec & {
  readonly text: (row: Row) => string;
  readonly secondary?: ((row: Row) => string | null | undefined) | undefined;
};

type TextColumnSpec<Row> = BaseColumnSpec & {
  readonly text: (row: Row) => string | null | undefined;
  readonly secondary?: ((row: Row) => string | null | undefined) | undefined;
};

type StatusColumnSpec<Row> = BaseColumnSpec & {
  readonly value: (row: Row) => string;
  readonly tone: (row: Row) => StatusTone;
};

type CopyIdColumnSpec<Row> = BaseColumnSpec & {
  readonly value: (row: Row) => string | null | undefined;
  readonly display?: ((value: string) => string) | undefined;
  readonly fallback?: string | undefined;
};

type NumberColumnSpec<Row> = BaseColumnSpec & {
  readonly value: (row: Row) => number | null | undefined;
  readonly format?: Intl.NumberFormatOptions | undefined;
  readonly locale?: string | undefined;
};

type TimestampColumnSpec<Row> = BaseColumnSpec & {
  readonly ms: (row: Row) => number | null | undefined;
  readonly locale?: string | undefined;
};

type LinkColumnSpec<Row> = BaseColumnSpec & {
  readonly text: (row: Row) => string | null | undefined;
  readonly href: (row: Row) => string | null | undefined;
  readonly isExternal?: boolean | undefined;
};

function defaultFormatNumber(
  value: number | null | undefined,
  locale: string,
  options?: Intl.NumberFormatOptions,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }

  return new Intl.NumberFormat(locale, options).format(value);
}

function defaultFormatTime(ms: number | null | undefined, locale: string): { iso: string; label: string } | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return null;
  }

  const date = new Date(ms);

  return {
    iso: date.toISOString(),
    label: date.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
  };
}

/**
 * Declarative column factories for `CollectionPage`, `CollectionSection`, and `DataTable`. Guarantees single-line
 * truncation, tabular numerals, right-aligned numbers/timestamps, and non-wrapping copyable IDs.
 */
export const tableColumns = {
  primary<Row>(spec: PrimaryColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    return {
      id: spec.id,
      label: spec.label,
      role: 'primary',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => {
        const secondary = spec.secondary?.(row) ?? undefined;

        return <DataTableText secondary={secondary}>{spec.text(row)}</DataTableText>;
      },
    };
  },

  text<Row>(spec: TextColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    return {
      id: spec.id,
      label: spec.label,
      role: 'text',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => {
        const value = spec.text(row);
        const secondary = spec.secondary?.(row) ?? undefined;

        return <DataTableText secondary={secondary}>{value ?? '—'}</DataTableText>;
      },
    };
  },

  status<Row>(spec: StatusColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    return {
      id: spec.id,
      label: spec.label,
      role: 'status',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => <Badge tone={spec.tone(row)}>{spec.value(row)}</Badge>,
    };
  },

  copyId<Row>(spec: CopyIdColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    return {
      id: spec.id,
      label: spec.label,
      role: 'text',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => {
        const raw = spec.value(row);

        if (raw === null || raw === undefined || raw.length === 0) {
          return <DataTableText>{spec.fallback ?? '—'}</DataTableText>;
        }

        const shown = spec.display === undefined ? raw : spec.display(raw);

        return (
          <span {...stylex.props(styles.copyRow)}>
            <span title={raw} {...stylex.props(styles.copyText)}>
              {shown}
            </span>
            <CopyValue value={raw} display="icon" label={spec.label} />
          </span>
        );
      },
    };
  },

  number<Row>(spec: NumberColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    const locale = spec.locale ?? 'en-US';

    return {
      id: spec.id,
      label: spec.label,
      role: 'number',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => (
        <DataTableText>{defaultFormatNumber(spec.value(row), locale, spec.format)}</DataTableText>
      ),
    };
  },

  timestamp<Row>(spec: TimestampColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    const locale = spec.locale ?? 'en-US';

    return {
      id: spec.id,
      label: spec.label,
      role: 'timestamp',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => {
        const formatted = defaultFormatTime(spec.ms(row), locale);

        if (formatted === null) {
          return <DataTableText>—</DataTableText>;
        }

        return <Timestamp dateTime={formatted.iso} label={formatted.label} />;
      },
    };
  },

  link<Row>(spec: LinkColumnSpec<Row>): DataTableColumn<Row> & { readonly canSort?: false } {
    return {
      id: spec.id,
      label: spec.label,
      role: 'text',
      ...(spec.width !== undefined && { width: spec.width }),
      ...(spec.isSecondary !== undefined && { isSecondary: spec.isSecondary }),
      cell: (row): ReactNode => {
        const href = spec.href(row);
        const text = spec.text(row);

        const hasHref = href !== null && href !== undefined;
        const hasText = text !== null && text !== undefined;

        if (!hasHref || !hasText) {
          return <DataTableText>—</DataTableText>;
        }

        return (
          <TextLink href={href} {...(spec.isExternal === true && { target: '_blank', rel: 'noreferrer' })}>
            {text}
          </TextLink>
        );
      },
    };
  },
} as const;
