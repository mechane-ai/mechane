/**
 * Explicit escape-hatch entry (`@mechane-ai/elements/unsafe`) for layouts or legacy compositions that fall outside the
 * primary Mechane Lego-block archetypes.
 *
 * Every Unsafe* component requires a non-empty `reason` prop so deviations stay loud, grep-able, and reviewable.
 */

import { createElement } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import {
  FilterChips as InternalCollectionFilterChips,
  CollectionPagination as InternalCollectionPagination,
  CollectionToolbar as InternalCollectionToolbar,
  DisplayOptions as InternalDisplayOptions,
} from '../../collections/src/collection-controls.tsx';
import type {
  FilterChipsProps as CollectionFilterChipsProps,
  CollectionPaginationProps,
  CollectionToolbarProps,
  DisplayOptionsProps,
} from '../../collections/src/collection-controls.tsx';
import { CollectionFilters as InternalCollectionFilters } from '../../collections/src/collection-filters.tsx';
import {
  CollectionEnd as InternalCollectionEnd,
  CollectionScroll as InternalCollectionScroll,
} from '../../collections/src/collection-scroll.tsx';
import type { CollectionEndProps, CollectionScrollProps } from '../../collections/src/collection-scroll.tsx';
import { DataTableTextPlaceholder as InternalDataTableTextPlaceholder } from '../../collections/src/data-table-text.tsx';
import type { DataTableTextPlaceholderProps } from '../../collections/src/data-table-text.tsx';
import { QueriedDataTable } from '../../collections/src/data-table.tsx';
import type { QueriedDataTableProps } from '../../collections/src/data-table.tsx';
import { Inspector as InternalInspector } from '../../collections/src/inspector.tsx';
import type { InspectorProps } from '../../collections/src/inspector.tsx';
import { ListFooter as InternalListFooter } from '../../collections/src/list-footer.tsx';
import { TableQueryFrame as InternalTableQueryFrame } from '../../collections/src/table-query.tsx';
import { ConfirmButton as InternalConfirmButton, IconLink as InternalIconLink } from '../../core/src/actions.tsx';
import { SectionHeading as InternalSectionHeading } from '../../core/src/section-heading.tsx';
import type { SectionHeadingProps } from '../../core/src/section-heading.tsx';
import {
  Columns as InternalColumns,
  Panel as InternalPanel,
  SurfaceLink as InternalSurfaceLink,
} from '../../core/src/surfaces.tsx';
import type { PanelProps } from '../../core/src/surfaces.tsx';
import { Prose as InternalProse } from '../../core/src/text.tsx';
import {
  AsyncRegion as InternalAsyncRegion,
  ContentReveal as InternalContentReveal,
} from '../../feedback/src/async-region.tsx';
import type { AsyncRegionProps, AsyncRegionState, ContentRevealProps } from '../../feedback/src/async-region.tsx';
import {
  ButtonPlaceholder as InternalButtonPlaceholder,
  FieldPlaceholder as InternalFieldPlaceholder,
} from '../../feedback/src/control-placeholders.tsx';
import type { ButtonPlaceholderProps, FieldPlaceholderProps } from '../../feedback/src/control-placeholders.tsx';
import {
  Skeleton as InternalSkeleton,
  SkeletonText as InternalSkeletonText,
  Spinner as InternalSpinner,
} from '../../feedback/src/skeleton.tsx';
import type { SkeletonProps, SkeletonTextProps, SpinnerProps } from '../../feedback/src/skeleton.tsx';
import { Select as InternalSelect } from '../../forms/src/select.tsx';
import { CollectionLayout as InternalCollectionLayout } from '../../layout/src/collection-layout.tsx';
import type { CollectionLayoutProps } from '../../layout/src/collection-layout.tsx';
import { FigureGrid as InternalFigureGrid } from '../../layout/src/figure-grid.tsx';
import type { FigureGridProps } from '../../layout/src/figure-grid.tsx';
import { PageInset as InternalPageInset } from '../../layout/src/page-inset.tsx';
import type { PageInsetProps } from '../../layout/src/page-inset.tsx';
import { PageLayout as InternalPageLayout, PageSection as InternalPageSection } from '../../layout/src/page-layout.tsx';
import { ToolbarAction as InternalToolbarAction } from '../../layout/src/page-toolbar.tsx';
import { RecordPageParts as InternalRecordPageParts } from '../../layout/src/record-page.tsx';
import { Resizable as InternalResizable } from '../../layout/src/resizable.tsx';
import { ViewStack as InternalViewStack } from '../../layout/src/view-stack.tsx';
import { ContentTabs as InternalContentTabs } from '../../navigation/src/content-tabs.tsx';
import type { ContentTabsProps } from '../../navigation/src/content-tabs.tsx';
import { Tabs as InternalTabs } from '../../navigation/src/tabs.tsx';
import { Drawer as InternalDrawer } from '../../overlays/src/drawer.tsx';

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
 * Escape hatch over raw `PageLayout`. Prefer `WorkspacePage`, `CollectionPage`, `RecordPage.View`, `WorkbenchPage`, or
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

/** Escape hatch over `CollectionLayout`. Prefer `CollectionPage` or `CollectionSection layout="fill"`. */
export function UnsafeCollectionLayout({ reason, ...props }: UnsafeCollectionLayoutProps): ReactNode {
  assertReason('UnsafeCollectionLayout', reason);

  return <InternalCollectionLayout {...props} />;
}

export type UnsafeToolbarActionProps = ComponentProps<typeof InternalToolbarAction> & UnsafeEscapeProps;

/** Escape hatch over `ToolbarAction`. Prefer typed `PageAction` / `PageActions`. */
export function UnsafeToolbarAction({ reason, ...props }: UnsafeToolbarActionProps): ReactNode {
  assertReason('UnsafeToolbarAction', reason);

  return <InternalToolbarAction {...props} />;
}

export type UnsafePanelProps = PanelProps & UnsafeEscapeProps;

/** Escape hatch over bordered `Panel` frames. Prefer `LinkCard`, `ActionCallout`, or flat surfaces. */
export function UnsafePanel({ reason, ...props }: UnsafePanelProps): ReactNode {
  assertReason('UnsafePanel', reason);

  return <InternalPanel {...props} />;
}

export type UnsafeColumnsProps = ComponentProps<typeof InternalColumns> & UnsafeEscapeProps;

/** Escape hatch over multi-column `Columns`. Prefer `MetricGrid` or `ChartGrid`. */
export function UnsafeColumns({ reason, ...props }: UnsafeColumnsProps): ReactNode {
  assertReason('UnsafeColumns', reason);

  return <InternalColumns {...props} />;
}

export type UnsafeProseProps = ComponentProps<typeof InternalProse> & UnsafeEscapeProps;

/** Escape hatch over preformatted `Prose`. Prefer `Text`, `CodeBlock`, or `Markdown`. */
export function UnsafeProse({ reason, ...props }: UnsafeProseProps): ReactNode {
  assertReason('UnsafeProse', reason);

  return <InternalProse {...props} />;
}

export type UnsafeIconLinkProps = ComponentProps<typeof InternalIconLink> & UnsafeEscapeProps;

/** Escape hatch over `IconLink`. Prefer `RouteLink` or typed `PageAction kind="navigate"`. */
export function UnsafeIconLink({ reason, ...props }: UnsafeIconLinkProps): ReactNode {
  assertReason('UnsafeIconLink', reason);

  return <InternalIconLink {...props} />;
}

export type UnsafeSectionHeadingProps = SectionHeadingProps & UnsafeEscapeProps;

/** Escape hatch over standalone `SectionHeading`. Prefer `CollectionSection` or `WorkspacePage`. */
export function UnsafeSectionHeading({ reason, ...props }: UnsafeSectionHeadingProps): ReactNode {
  assertReason('UnsafeSectionHeading', reason);

  return <InternalSectionHeading {...props} />;
}

export type UnsafeDataTableProps<Row extends object> = QueriedDataTableProps<Row> & UnsafeEscapeProps;

/** Escape hatch over queried `DataTable`. Prefer `CollectionPage` or `CollectionSection`. */
export function UnsafeDataTable<Row extends object>({ reason, ...props }: UnsafeDataTableProps<Row>): ReactNode {
  assertReason('UnsafeDataTable', reason);

  return <QueriedDataTable {...props} />;
}

export type UnsafeCollectionToolbarProps = CollectionToolbarProps & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionToolbar`. */
export function UnsafeCollectionToolbar({ reason, ...props }: UnsafeCollectionToolbarProps): ReactNode {
  assertReason('UnsafeCollectionToolbar', reason);

  return <InternalCollectionToolbar {...props} />;
}

export type UnsafeCollectionFilterChipsProps = CollectionFilterChipsProps & UnsafeEscapeProps;

/** Escape hatch over applied collection `FilterChips`. */
export function UnsafeCollectionFilterChips({ reason, ...props }: UnsafeCollectionFilterChipsProps): ReactNode {
  assertReason('UnsafeCollectionFilterChips', reason);

  return <InternalCollectionFilterChips {...props} />;
}

export type UnsafeDisplayOptionsProps = DisplayOptionsProps & UnsafeEscapeProps;

/** Escape hatch over standalone `DisplayOptions`. */
export function UnsafeDisplayOptions({ reason, ...props }: UnsafeDisplayOptionsProps): ReactNode {
  assertReason('UnsafeDisplayOptions', reason);

  return <InternalDisplayOptions {...props} />;
}

export type UnsafeCollectionPaginationProps = CollectionPaginationProps & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionPagination`. */
export function UnsafeCollectionPagination({ reason, ...props }: UnsafeCollectionPaginationProps): ReactNode {
  assertReason('UnsafeCollectionPagination', reason);

  return <InternalCollectionPagination {...props} />;
}

export type UnsafeCollectionScrollProps = CollectionScrollProps & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionScroll`. */
export function UnsafeCollectionScroll({ reason, ...props }: UnsafeCollectionScrollProps): ReactNode {
  assertReason('UnsafeCollectionScroll', reason);

  return <InternalCollectionScroll {...props} />;
}

export type UnsafeCollectionEndProps = CollectionEndProps & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionEnd`. */
export function UnsafeCollectionEnd({ reason, ...props }: UnsafeCollectionEndProps): ReactNode {
  assertReason('UnsafeCollectionEnd', reason);

  return <InternalCollectionEnd {...props} />;
}

export type UnsafeListFooterProps = ComponentProps<typeof InternalListFooter> & UnsafeEscapeProps;

/** Escape hatch over standalone `ListFooter`. */
export function UnsafeListFooter({ reason, ...props }: UnsafeListFooterProps): ReactNode {
  assertReason('UnsafeListFooter', reason);

  return <InternalListFooter {...props} />;
}

export type UnsafeDataTableTextPlaceholderProps = DataTableTextPlaceholderProps & UnsafeEscapeProps;

/** Escape hatch over `DataTableTextPlaceholder`. */
export function UnsafeDataTableTextPlaceholder({ reason, ...props }: UnsafeDataTableTextPlaceholderProps): ReactNode {
  assertReason('UnsafeDataTableTextPlaceholder', reason);

  return <InternalDataTableTextPlaceholder {...props} />;
}

export type UnsafeInspectorProps = InspectorProps & UnsafeEscapeProps;

/** Escape hatch over side-by-side `Inspector`. Prefer `RecordPage.View` or `WorkbenchPage`. */
export function UnsafeInspector({ reason, ...props }: UnsafeInspectorProps): ReactNode {
  assertReason('UnsafeInspector', reason);

  return <InternalInspector {...props} />;
}

export type UnsafeTableQueryFrameProps = ComponentProps<typeof InternalTableQueryFrame> & UnsafeEscapeProps;

/** Escape hatch over `TableQueryFrame`. */
export function UnsafeTableQueryFrame({ reason, ...props }: UnsafeTableQueryFrameProps): ReactNode {
  assertReason('UnsafeTableQueryFrame', reason);

  return <InternalTableQueryFrame {...props} />;
}

export type UnsafeFigureGridProps = FigureGridProps & UnsafeEscapeProps;

/** Escape hatch over `FigureGrid`. Prefer `ChartGrid` with `layout="2-up" | "hero-aside" | "3-up"`. */
export function UnsafeFigureGrid({ reason, ...props }: UnsafeFigureGridProps): ReactNode {
  assertReason('UnsafeFigureGrid', reason);

  return <InternalFigureGrid {...props} />;
}

export type UnsafeContentTabsProps<TabId extends string = string> = ContentTabsProps<TabId> & UnsafeEscapeProps;

/** Escape hatch over standalone `ContentTabs`. Prefer `WorkspacePage` or `RecordPage.View` tabs. */
export function UnsafeContentTabs<TabId extends string = string>({
  reason,
  ...props
}: UnsafeContentTabsProps<TabId>): ReactNode {
  assertReason('UnsafeContentTabs', reason);

  return <InternalContentTabs {...props} />;
}

export type UnsafeAsyncRegionState = AsyncRegionState;
export type UnsafeAsyncRegionProps = AsyncRegionProps & UnsafeEscapeProps;

/** Escape hatch over `AsyncRegion`. Prefer `ReadView`. */
export function UnsafeAsyncRegion({ reason, ...props }: UnsafeAsyncRegionProps): ReactNode {
  assertReason('UnsafeAsyncRegion', reason);

  return <InternalAsyncRegion {...props} />;
}

export type UnsafeContentRevealProps = ContentRevealProps & UnsafeEscapeProps;

/** Escape hatch over `ContentReveal`. Prefer `ReadView`. */
export function UnsafeContentReveal({ reason, ...props }: UnsafeContentRevealProps): ReactNode {
  assertReason('UnsafeContentReveal', reason);

  return <InternalContentReveal {...props} />;
}

export type UnsafeSkeletonProps = SkeletonProps & UnsafeEscapeProps;

/** Escape hatch over `Skeleton`. Prefer archetype, chart, or table placeholders. */
export function UnsafeSkeleton({ reason, ...props }: UnsafeSkeletonProps): ReactNode {
  assertReason('UnsafeSkeleton', reason);

  return <InternalSkeleton {...props} />;
}

export type UnsafeSkeletonTextProps = SkeletonTextProps & UnsafeEscapeProps;

/** Escape hatch over raw `SkeletonText`. Prefer `WorkspacePagePlaceholder` or `RecordPage.View` `read`. */
export function UnsafeSkeletonText({ reason, ...props }: UnsafeSkeletonTextProps): ReactNode {
  assertReason('UnsafeSkeletonText', reason);

  return <InternalSkeletonText {...props} />;
}

export type UnsafeSpinnerProps = SpinnerProps & UnsafeEscapeProps;

/** Escape hatch over raw `Spinner`. Prefer geometry-preserving placeholders via `ReadView`. */
export function UnsafeSpinner({ reason, ...props }: UnsafeSpinnerProps): ReactNode {
  assertReason('UnsafeSpinner', reason);

  return <InternalSpinner {...props} />;
}

export type UnsafeButtonPlaceholderProps = ButtonPlaceholderProps & UnsafeEscapeProps;

/** Escape hatch over `ButtonPlaceholder`. */
export function UnsafeButtonPlaceholder({ reason, ...props }: UnsafeButtonPlaceholderProps): ReactNode {
  assertReason('UnsafeButtonPlaceholder', reason);

  return <InternalButtonPlaceholder {...props} />;
}

export type UnsafeFieldPlaceholderProps = FieldPlaceholderProps & UnsafeEscapeProps;

/** Escape hatch over `FieldPlaceholder`. */
export function UnsafeFieldPlaceholder({ reason, ...props }: UnsafeFieldPlaceholderProps): ReactNode {
  assertReason('UnsafeFieldPlaceholder', reason);

  return <InternalFieldPlaceholder {...props} />;
}

export type UnsafeConfirmButtonProps = ComponentProps<typeof InternalConfirmButton> & UnsafeEscapeProps;

/** Escape hatch over standalone `ConfirmButton`. Prefer `ConfirmDialog` or `PageAction kind="destructive"`. */
export function UnsafeConfirmButton({ reason, ...props }: UnsafeConfirmButtonProps): ReactNode {
  assertReason('UnsafeConfirmButton', reason);

  return <InternalConfirmButton {...props} />;
}

export type UnsafeSurfaceLinkProps = ComponentProps<typeof InternalSurfaceLink> & UnsafeEscapeProps;

/** Escape hatch over `SurfaceLink`. Prefer `LinkCard` or `TextLink`. */
export function UnsafeSurfaceLink({ reason, ...props }: UnsafeSurfaceLinkProps): ReactNode {
  assertReason('UnsafeSurfaceLink', reason);

  return <InternalSurfaceLink {...props} />;
}

export type UnsafeCollectionFiltersProps = ComponentProps<typeof InternalCollectionFilters> & UnsafeEscapeProps;

/** Escape hatch over standalone `CollectionFilters`. Prefer `CollectionPage` or `CollectionSection`. */
export function UnsafeCollectionFilters({ reason, ...props }: UnsafeCollectionFiltersProps): ReactNode {
  assertReason('UnsafeCollectionFilters', reason);

  return <InternalCollectionFilters {...props} />;
}

export type UnsafeSelectRootProps<Value = string> = ComponentProps<typeof InternalSelect.Root<Value>> &
  UnsafeEscapeProps;

function cloneWithoutReason<Props extends object>(props: Props & UnsafeEscapeProps): Props {
  const target: Partial<Props> = {};
  const copy = Object.assign(target, props);

  Reflect.deleteProperty(copy, 'reason');

  return copy;
}

function UnsafeSelectRoot<Value = string>(props: UnsafeSelectRootProps<Value>): ReactNode {
  assertReason('UnsafeSelect.Root', props.reason);

  return createElement(InternalSelect.Root<Value>, cloneWithoutReason(props));
}

/** Escape hatch over compound `Select`. Prefer `SelectControl` or `Combobox`. */
export const UnsafeSelect = { ...InternalSelect, Root: UnsafeSelectRoot };

export type UnsafeRecordPageLayoutProps<Item extends string = string> = ComponentProps<
  typeof InternalRecordPageParts.Layout<Item>
> &
  UnsafeEscapeProps;

function UnsafeRecordPageLayout<Item extends string = string>({
  reason,
  ...props
}: UnsafeRecordPageLayoutProps<Item>): ReactNode {
  assertReason('UnsafeRecordPage.Layout', reason);

  return <InternalRecordPageParts.Layout<Item> {...props} />;
}

/** Escape hatch over compound `RecordPage` parts. Prefer `RecordPage.View`. */
export const UnsafeRecordPage = { ...InternalRecordPageParts, Layout: UnsafeRecordPageLayout };

export type UnsafeResizableRootProps = ComponentProps<typeof InternalResizable.Root> & UnsafeEscapeProps;

function UnsafeResizableRoot({ reason, ...props }: UnsafeResizableRootProps): ReactNode {
  assertReason('UnsafeResizable.Root', reason);

  return <InternalResizable.Root {...props} />;
}

/** Escape hatch over compound `Resizable`. Prefer `Workbench` or `WorkbenchPage`. */
export const UnsafeResizable = { ...InternalResizable, Root: UnsafeResizableRoot };

export type UnsafeViewStackRootProps = ComponentProps<typeof InternalViewStack.Root> & UnsafeEscapeProps;

function UnsafeViewStackRoot({ reason, ...props }: UnsafeViewStackRootProps): ReactNode {
  assertReason('UnsafeViewStack.Root', reason);

  return <InternalViewStack.Root {...props} />;
}

/** Escape hatch over `ViewStack`. Prefer `WorkspacePage` tabs or `RecordPage.View` tabs. */
export const UnsafeViewStack = { ...InternalViewStack, Root: UnsafeViewStackRoot };

export type UnsafeTabsRootProps<Value extends string = string> = ComponentProps<typeof InternalTabs.Root<Value>> &
  UnsafeEscapeProps;

function UnsafeTabsRoot<Value extends string = string>({ reason, ...props }: UnsafeTabsRootProps<Value>): ReactNode {
  assertReason('UnsafeTabs.Root', reason);

  return <InternalTabs.Root<Value> {...props} />;
}

/** Escape hatch over compound `Tabs`. Prefer `WorkspacePage` or `RecordPage.View` tabs. */
export const UnsafeTabs = { ...InternalTabs, Root: UnsafeTabsRoot };

export type UnsafeDrawerRootProps = ComponentProps<typeof InternalDrawer.Root> & UnsafeEscapeProps;

function UnsafeDrawerRoot({ reason, ...props }: UnsafeDrawerRootProps): ReactNode {
  assertReason('UnsafeDrawer.Root', reason);

  return <InternalDrawer.Root {...props} />;
}

/** Escape hatch over compound `Drawer`. Prefer `AppShell` navigation or `RecordPage.View`. */
export const UnsafeDrawer = { ...InternalDrawer, Root: UnsafeDrawerRoot };

export { useLocalTableQuery as useUnsafeLocalTableQuery } from '../../collections/src/table-query.tsx';
export { useCollectionControls as useUnsafeCollectionControls } from '../../collections/src/use-collection-controls.tsx';
export type { RecordPageAsideProps, RecordPageBodyProps, RecordPageInsetProps } from '../../layout/src/record-page.tsx';
