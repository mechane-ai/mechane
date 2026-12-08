/**
 * Explicit escape-hatch entry (`@mechane-ai/elements/unsafe`) for layouts or legacy compositions that fall outside the
 * primary Mechane Lego-block archetypes.
 *
 * Every Unsafe* component requires a non-empty `reason` prop so deviations stay loud, grep-able, and reviewable.
 */

import type { ComponentProps, ReactNode } from 'react';
import { CollectionToolbar as InternalCollectionToolbar } from '../../collections/src/collection-controls.tsx';
import type { CollectionToolbarProps } from '../../collections/src/collection-controls.tsx';
import { QueriedDataTable } from '../../collections/src/data-table.tsx';
import type { QueriedDataTableProps } from '../../collections/src/data-table.tsx';
import { TableQueryFrame as InternalTableQueryFrame } from '../../collections/src/table-query.tsx';
import { SectionHeading as InternalSectionHeading } from '../../core/src/section-heading.tsx';
import type { SectionHeadingProps } from '../../core/src/section-heading.tsx';
import { Panel as InternalPanel } from '../../core/src/surfaces.tsx';
import type { PanelProps } from '../../core/src/surfaces.tsx';
import { CollectionLayout as InternalCollectionLayout } from '../../layout/src/collection-layout.tsx';
import type { CollectionLayoutProps } from '../../layout/src/collection-layout.tsx';
import { PageInset as InternalPageInset } from '../../layout/src/page-inset.tsx';
import type { PageInsetProps } from '../../layout/src/page-inset.tsx';
import { PageLayout as InternalPageLayout, PageSection as InternalPageSection } from '../../layout/src/page-layout.tsx';
import { ToolbarAction as InternalToolbarAction } from '../../layout/src/page-toolbar.tsx';

export type UnsafeEscapeProps = {
  /** Concrete justification for stepping outside standard Mechane archetypes. */
  readonly reason: string;
};

function assertReason(componentName: string, reason: string): void {
  if (reason.trim().length === 0) {
    throw new Error(
      `${componentName} requires a non-empty reason prop explaining why a standard archetype does not fit.`,
    );
  }
}

export type UnsafePageLayoutProps<Item extends string = string> = ComponentProps<typeof InternalPageLayout<Item>> &
  UnsafeEscapeProps;

/**
 * Escape hatch over raw `PageLayout`. Prefer `WorkspacePage`, `CollectionPage`, `RecordPage`, `Workbench`, or
 * `FocusPage`.
 */
export function UnsafePageLayout<Item extends string = string>({
  reason,
  ...props
}: UnsafePageLayoutProps<Item>): ReactNode {
  assertReason('UnsafePageLayout', reason);

  return <InternalPageLayout {...props} />;
}

export type UnsafePageSectionProps = ComponentProps<typeof InternalPageSection> & UnsafeEscapeProps;

/** Escape hatch over `PageSection`. Prefer `WorkspacePage` tabs or `CollectionSection`. */
export function UnsafePageSection({ reason, ...props }: UnsafePageSectionProps): ReactNode {
  assertReason('UnsafePageSection', reason);

  return <InternalPageSection {...props} />;
}

export type UnsafePageInsetProps = PageInsetProps & UnsafeEscapeProps;

/** Escape hatch over `PageInset`. Standard archetypes apply insets intrinsically. */
export function UnsafePageInset({ reason, ...props }: UnsafePageInsetProps): ReactNode {
  assertReason('UnsafePageInset', reason);

  return <InternalPageInset {...props} />;
}

export type UnsafeCollectionLayoutProps = CollectionLayoutProps & UnsafeEscapeProps;

/** Escape hatch over `CollectionLayout`. Prefer `CollectionPage` or `CollectionSection`. */
export function UnsafeCollectionLayout({ reason, ...props }: UnsafeCollectionLayoutProps): ReactNode {
  assertReason('UnsafeCollectionLayout', reason);

  return <InternalCollectionLayout {...props} />;
}

export type UnsafeToolbarActionProps = ComponentProps<typeof InternalToolbarAction> & UnsafeEscapeProps;

/** Escape hatch over `ToolbarAction`. Prefer typed `PageAction` on `WorkspacePage` or `RecordPage.View`. */
export function UnsafeToolbarAction({ reason, ...props }: UnsafeToolbarActionProps): ReactNode {
  assertReason('UnsafeToolbarAction', reason);

  return <InternalToolbarAction {...props} />;
}

export type UnsafePanelProps = PanelProps & UnsafeEscapeProps;

/** Escape hatch over bordered `Panel` frames. Never wrap tables, metrics, or charts in `Panel`. */
export function UnsafePanel({ reason, ...props }: UnsafePanelProps): ReactNode {
  assertReason('UnsafePanel', reason);

  return <InternalPanel {...props} />;
}

export type UnsafeSectionHeadingProps = SectionHeadingProps & UnsafeEscapeProps;

/** Escape hatch over standalone `SectionHeading`. Prefer `CollectionSection` or `WorkspacePage`. */
export function UnsafeSectionHeading({ reason, ...props }: UnsafeSectionHeadingProps): ReactNode {
  assertReason('UnsafeSectionHeading', reason);

  return <InternalSectionHeading {...props} />;
}

export type UnsafeDataTableProps<Row extends object> = QueriedDataTableProps<Row> & UnsafeEscapeProps;

/**
 * Escape hatch over queried `DataTable`. Prefer `CollectionPage` or `CollectionSection` so query controls attach to the
 * header.
 */
export function UnsafeDataTable<Row extends object>({ reason, ...props }: UnsafeDataTableProps<Row>): ReactNode {
  assertReason('UnsafeDataTable', reason);

  return <QueriedDataTable {...props} />;
}

export type UnsafeCollectionToolbarProps = CollectionToolbarProps & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionToolbar`. Prefer `CollectionPage` or `CollectionSection`. */
export function UnsafeCollectionToolbar({ reason, ...props }: UnsafeCollectionToolbarProps): ReactNode {
  assertReason('UnsafeCollectionToolbar', reason);

  return <InternalCollectionToolbar {...props} />;
}

export type UnsafeTableQueryFrameProps = ComponentProps<typeof InternalTableQueryFrame> & UnsafeEscapeProps;

/** Escape hatch over `TableQueryFrame`. Prefer `CollectionPage` or `CollectionSection`. */
export function UnsafeTableQueryFrame({ reason, ...props }: UnsafeTableQueryFrameProps): ReactNode {
  assertReason('UnsafeTableQueryFrame', reason);

  return <InternalTableQueryFrame {...props} />;
}

export { CollectionFilters as UnsafeCollectionFilters } from '../../collections/src/collection-filters.tsx';
export { useLocalTableQuery as useUnsafeLocalTableQuery } from '../../collections/src/table-query.tsx';
export { useCollectionControls as useUnsafeCollectionControls } from '../../collections/src/use-collection-controls.tsx';
export { Tabs as UnsafeTabs } from '../../navigation/src/tabs.tsx';
export { Drawer as UnsafeDrawer } from '../../overlays/src/drawer.tsx';
