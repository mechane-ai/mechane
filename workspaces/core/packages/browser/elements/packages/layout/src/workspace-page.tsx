import * as stylex from '@stylexjs/stylex';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, CopyValue, RouteLink } from '../../core/src/index.ts';
import { Freshness } from '../../feedback/src/index.ts';
import type { FreshnessState } from '../../feedback/src/index.ts';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { spacing } from '../../foundations/src/tokens.stylex.ts';
import { Breadcrumb, isCurrentPageClick } from '../../navigation/src/index.ts';
import type { PageNavigationItem } from '../../navigation/src/index.ts';
import { Tabs } from '../../navigation/src/tabs.tsx';
import { ConfirmDialog, Menu } from '../../overlays/src/index.ts';
import { PageInset } from './page-inset.tsx';
import { PageLayout } from './page-layout.tsx';
import { ReadingColumn } from './reading-column.tsx';

const styles = stylex.create({
  body: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
  block: { minWidth: 0 },
  tabBar: { flexShrink: 0 },
  tabPanel: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0, paddingTop: 0 },
  actionRow: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  actionButtonContent: { display: 'inline-flex', alignItems: 'center', gap: spacing.xs },
  linkAction: { display: 'inline-flex', alignItems: 'center', gap: spacing.xs },
});

type ForbiddenRefreshPrefix = 'refresh' | 'reload' | 'refetch';

/** Compile-time guard forbidding manual Refresh / Reload / Refetch action labels on page headers. */
export type NonRefreshLabel<Label extends string = string> =
  Lowercase<Label> extends ForbiddenRefreshPrefix | `${ForbiddenRefreshPrefix} ${string}` ? never : Label;

export type PageActionMenuItem = {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
  readonly isDisabled?: boolean | undefined;
};

/**
 * Typed page-header action for `WorkspacePage`, `RecordPage.View`, `CollectionPage`, `CollectionSection`, and
 * `WorkbenchPage`. Manual Refresh buttons are excluded at compile time and runtime; destructive actions require
 * built-in confirmation copy.
 */
export type PageAction<Label extends string = string> =
  | {
      readonly kind: 'create';
      readonly label: NonRefreshLabel<Label>;
      readonly onAction: () => void;
      readonly icon?: ReactNode;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    }
  | {
      readonly kind: 'navigate';
      readonly label: NonRefreshLabel<Label>;
      readonly href: string;
      readonly onNavigate?: (() => void) | undefined;
      readonly icon?: ReactNode;
      readonly trailingIcon?: ReactNode;
      readonly isExternal?: boolean | undefined;
      readonly appearance?: 'link' | 'button' | undefined;
    }
  | {
      readonly kind: 'export';
      readonly label: NonRefreshLabel<Label>;
      readonly onAction: () => void;
      readonly icon?: ReactNode;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    }
  | {
      readonly kind: 'copy';
      readonly label: NonRefreshLabel<Label>;
      readonly value: string;
      readonly copiedLabel?: string | undefined;
    }
  | {
      readonly kind: 'menu';
      readonly label: NonRefreshLabel<Label>;
      readonly icon?: ReactNode;
      readonly items: ReadonlyArray<PageActionMenuItem>;
      readonly isDisabled?: boolean | undefined;
    }
  | {
      readonly kind: 'action';
      readonly label: NonRefreshLabel<Label>;
      readonly onAction: () => void;
      readonly icon?: ReactNode;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    }
  | {
      readonly kind: 'destructive';
      readonly label: NonRefreshLabel<Label>;
      readonly confirmTitle: string;
      readonly confirmDescription: ReactNode;
      readonly confirmLabel?: string | undefined;
      readonly requireTypedMatch?: string | undefined;
      readonly onConfirm: () => void;
      readonly icon?: ReactNode;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    };

/** Bounded header action list (1 to 3 actions) preventing toolbar sprawl. */
export type PageActions =
  | PageAction
  | readonly [PageAction]
  | readonly [PageAction, PageAction]
  | readonly [PageAction, PageAction, PageAction];

/**
 * Surface bleed mode: `full` spans edge-to-edge (collections, tables), `inset` applies standard page padding (charts,
 * grids), and `reading` wraps content in a `ReadingColumn` for prose and forms.
 */
export type SurfaceBleed = 'full' | 'inset' | 'reading';

/** Single-view body capped at 1 primary surface, or 1 inset summary strip paired with 1 primary surface. */
export type WorkspaceSurfaceBody =
  | { readonly kind: 'single'; readonly surface: ReactNode; readonly bleed?: SurfaceBleed | undefined }
  | {
      readonly kind: 'summary-and-surface';
      readonly summary: ReactNode;
      readonly surface: ReactNode;
      readonly bleed?: SurfaceBleed | undefined;
    };

/** One tab inside `WorkspacePage`. Supply `href` for route-backed navigation tabs, or omit for local tab state. */
export type WorkspaceTab<TabId extends string = string> = {
  readonly id: TabId;
  readonly label: string;
  readonly href?: string | undefined;
  readonly content: WorkspaceSurfaceBody;
};

/** One route tab inside a router-outlet `WorkspacePage` (`kind: 'route-tabs'`). */
export type WorkspaceRouteTab<TabId extends string = string> = {
  readonly id: TabId;
  readonly label: string;
  readonly href: string;
};

/** Breadcrumb segment for hierarchical workspace titles (e.g. `Costs > Account`). */
export type WorkspaceBreadcrumb = {
  readonly label: string;
  readonly href?: string | undefined;
  readonly onNavigate?: (() => void) | undefined;
};

/**
 * Closed body union for `WorkspacePage`. Caps each screen to 1 primary surface (or 1 summary strip + 1 surface) and
 * requires `tabs` or `route-tabs` (`>= 2`) for multi-view destinations.
 */
export type WorkspaceBody<TabId extends string = string> =
  | WorkspaceSurfaceBody
  | {
      readonly kind: 'tabs';
      readonly label: string;
      readonly tabs: readonly [WorkspaceTab<TabId>, WorkspaceTab<TabId>, ...ReadonlyArray<WorkspaceTab<TabId>>];
      readonly selectedId?: TabId | undefined;
      readonly defaultSelectedId?: TabId | undefined;
      readonly onSelectTab?: ((tabId: TabId) => void) | undefined;
    }
  | {
      readonly kind: 'route-tabs';
      readonly label: string;
      readonly tabs: readonly [
        WorkspaceRouteTab<TabId>,
        WorkspaceRouteTab<TabId>,
        ...ReadonlyArray<WorkspaceRouteTab<TabId>>,
      ];
      readonly selectedId: TabId;
      readonly onNavigate?: ((tabId: TabId) => void) | undefined;
      readonly outlet: ReactNode;
      readonly bleed?: SurfaceBleed | undefined;
    };

export type WorkspacePageProps<TabId extends string = string> = {
  readonly title: string;
  readonly breadcrumbs?: ReadonlyArray<WorkspaceBreadcrumb> | undefined;
  readonly body: WorkspaceBody<TabId>;
  readonly action?: PageAction | undefined;
  readonly actions?: PageActions | undefined;
  readonly status?: ReactNode;
  readonly freshness?: FreshnessState | undefined;
  /** Non-button view scope picker (e.g. world combobox or time window segmented control) mounted in the header. */
  readonly scopeControl?: ReactNode;
  readonly scrollRestorationId?: string | undefined;
};

const FORBIDDEN_REFRESH_WORDS: ReadonlySet<string> = new Set(['refresh', 'reload', 'refetch']);
const REFRESH_LABEL_WORDS_MAX = 2;

function isForbiddenRefreshLabel(label: string): boolean {
  const words = label
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);

  const first = words[0] ?? '';

  return words.length <= REFRESH_LABEL_WORDS_MAX && FORBIDDEN_REFRESH_WORDS.has(first);
}

function assertNotRefreshAction(action: PageAction): void {
  if (isForbiddenRefreshLabel(action.label)) {
    throw new Error(
      `Page action "${action.label}" looks like a manual Refresh button. Live data updates automatically; show Retry only inside an inline failure state.`,
    );
  }
}

type PageActionTuple =
  | readonly [PageAction]
  | readonly [PageAction, PageAction]
  | readonly [PageAction, PageAction, PageAction];

function isActionTuple(value: PageActions): value is PageActionTuple {
  return Array.isArray(value);
}

function normalizePageActions(
  action: PageAction | undefined,
  actions: PageActions | undefined,
): ReadonlyArray<PageAction> {
  if (actions !== undefined) {
    return isActionTuple(actions) ? actions : [actions];
  }

  return action === undefined ? [] : [action];
}

function DestructiveActionButton({
  action,
}: {
  readonly action: Extract<PageAction, { readonly kind: 'destructive' }>;
}): ReactNode {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        tone="danger"
        density="compact"
        {...(action.isDisabled !== undefined && { disabled: action.isDisabled })}
        {...(action.isPending !== undefined && { isPending: action.isPending })}
        onClick={() => setIsOpen(true)}
      >
        <span {...stylex.props(styles.actionButtonContent)}>
          {action.icon}
          <span>{action.label}</span>
        </span>
      </Button>
      <ConfirmDialog
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title={action.confirmTitle}
        description={action.confirmDescription}
        confirmLabel={action.confirmLabel ?? action.label}
        tone="danger"
        {...(action.requireTypedMatch !== undefined && { requireTypedMatch: action.requireTypedMatch })}
        {...(action.isPending !== undefined && { isPending: action.isPending })}
        onConfirm={() => {
          setIsOpen(false);
          action.onConfirm();
        }}
      />
    </>
  );
}

function SinglePageAction({ action }: { readonly action: PageAction }): ReactNode {
  assertNotRefreshAction(action);

  if (action.kind === 'navigate') {
    const isExternal = action.isExternal === true;
    const isButton = action.appearance === 'button';

    if (isButton && action.onNavigate !== undefined && !isExternal) {
      return (
        <Button variant="outline" density="compact" onClick={() => action.onNavigate?.()}>
          <span {...stylex.props(styles.actionButtonContent)}>
            {action.icon}
            <span>{action.label}</span>
            {action.trailingIcon}
          </span>
        </Button>
      );
    }

    return (
      <RouteLink
        href={action.href}
        {...(isExternal && { target: '_blank', rel: 'noreferrer' })}
        onClick={(event) => {
          const isUninterceptable = action.onNavigate === undefined || isExternal;
          const isNotPlainClick = event.defaultPrevented || !isCurrentPageClick(event);

          if (isUninterceptable || isNotPlainClick) {
            return;
          }

          event.preventDefault();
          action.onNavigate();
        }}
        {...stylex.props(styles.linkAction)}
      >
        {action.icon}
        <span>{action.label}</span>
        {action.trailingIcon ?? (isExternal ? <ArrowUpRight size={14} aria-hidden /> : null)}
      </RouteLink>
    );
  }

  if (action.kind === 'copy') {
    return (
      <CopyValue
        value={action.value}
        label={action.label}
        {...(action.copiedLabel !== undefined && { copiedLabel: action.copiedLabel })}
      />
    );
  }

  if (action.kind === 'menu') {
    return (
      <Menu.Root>
        <Menu.Trigger
          render={
            <Button
              variant="outline"
              density="compact"
              {...(action.isDisabled !== undefined && { disabled: action.isDisabled })}
            />
          }
        >
          <span {...stylex.props(styles.actionButtonContent)}>
            {action.icon}
            <span>{action.label}</span>
            <ChevronDown size={14} aria-hidden />
          </span>
        </Menu.Trigger>
        <Menu.Popup align="end">
          {action.items.map((item) => (
            <Menu.Item
              key={item.id}
              {...(item.isDisabled !== undefined && { disabled: item.isDisabled })}
              onSelect={() => item.onSelect()}
            >
              {item.label}
            </Menu.Item>
          ))}
        </Menu.Popup>
      </Menu.Root>
    );
  }

  if (action.kind === 'destructive') {
    return <DestructiveActionButton action={action} />;
  }

  const variant = action.kind === 'create' ? 'solid' : 'outline';

  return (
    <Button
      variant={variant}
      density="compact"
      {...(action.isDisabled !== undefined && { disabled: action.isDisabled })}
      {...(action.isPending !== undefined && { isPending: action.isPending })}
      onClick={() => action.onAction()}
    >
      <span {...stylex.props(styles.actionButtonContent)}>
        {action.icon}
        <span>{action.label}</span>
      </span>
    </Button>
  );
}

/** Renders header metadata (`freshness`, `status`, `scopeControl`) and up to 3 typed `PageAction` controls. */
export function renderPageActions(options: {
  readonly action?: PageAction | undefined;
  readonly actions?: PageActions | undefined;
  readonly status?: ReactNode;
  readonly freshness?: FreshnessState | undefined;
  readonly scopeControl?: ReactNode;
}): ReactNode {
  const list = normalizePageActions(options.action, options.actions);
  const hasStatus = options.status !== undefined && options.status !== null;
  const hasScope = options.scopeControl !== undefined && options.scopeControl !== null;
  const hasFreshness = options.freshness !== undefined;

  const hasMeta = hasStatus || hasScope || hasFreshness;

  if (list.length === 0 && !hasMeta) {
    return undefined;
  }

  return (
    <div {...stylex.props(styles.actionRow)}>
      {hasFreshness && <Freshness state={options.freshness} />}
      {hasStatus && options.status}
      {hasScope && options.scopeControl}
      {list.map((item) => (
        <SinglePageAction key={`${item.kind}-${item.label}`} action={item} />
      ))}
    </div>
  );
}

function wrapSurface(node: ReactNode, bleed: SurfaceBleed): ReactNode {
  if (bleed === 'full') {
    return node;
  }

  if (bleed === 'reading') {
    return (
      <PageInset>
        <ReadingColumn>{node}</ReadingColumn>
      </PageInset>
    );
  }

  return <PageInset>{node}</PageInset>;
}

function renderSurfaceBody(body: WorkspaceSurfaceBody): ReactNode {
  const bleed = body.bleed ?? 'inset';
  const surfaceNode = wrapSurface(body.surface, bleed);

  if (body.kind === 'single') {
    return (
      <div data-mechane-block="surface" data-mechane-bleed={bleed} {...stylex.props(styles.body)}>
        {surfaceNode}
      </div>
    );
  }

  return (
    <div {...stylex.props(styles.body)}>
      <div data-mechane-block="summary" data-mechane-bleed="inset" {...stylex.props(styles.block)}>
        <PageInset>{body.summary}</PageInset>
      </div>
      <div data-mechane-block="surface" data-mechane-bleed={bleed} {...stylex.props(styles.body)}>
        {surfaceNode}
      </div>
    </div>
  );
}

function renderWorkspaceTitle(title: string, breadcrumbs: ReadonlyArray<WorkspaceBreadcrumb> | undefined): ReactNode {
  if (breadcrumbs === undefined || breadcrumbs.length === 0) {
    return title;
  }

  return (
    <Breadcrumb.Root aria-label="Breadcrumb">
      <Breadcrumb.List>
        {breadcrumbs.map((crumb) => (
          <Breadcrumb.Item key={`${crumb.href ?? 'crumb'}-${crumb.label}`}>
            {crumb.href === undefined ? (
              <Breadcrumb.Current>{crumb.label}</Breadcrumb.Current>
            ) : (
              <Breadcrumb.Link
                href={crumb.href}
                onClick={(event) => {
                  if (crumb.onNavigate === undefined || event.defaultPrevented || !isCurrentPageClick(event)) {
                    return;
                  }

                  event.preventDefault();
                  crumb.onNavigate();
                }}
              >
                {crumb.label}
              </Breadcrumb.Link>
            )}
          </Breadcrumb.Item>
        ))}
        <Breadcrumb.Item>
          <Breadcrumb.Current>{title}</Breadcrumb.Current>
        </Breadcrumb.Item>
      </Breadcrumb.List>
    </Breadcrumb.Root>
  );
}

/**
 * Primary shell for overviews, analytics, and multi-view workspaces. Enforces editorial restraint structurally: at most
 * 1 primary surface (optionally paired with 1 summary strip), or a built-in tab bar (`tabs` or `route-tabs`, `>= 2`).
 */
export function WorkspacePage<TabId extends string = string>({
  title,
  breadcrumbs,
  body,
  action,
  actions,
  status,
  freshness,
  scopeControl,
  scrollRestorationId,
}: WorkspacePageProps<TabId>): ReactNode {
  const firstTabId = body.kind === 'tabs' ? body.tabs[0].id : undefined;

  const [localTabId, setLocalTabId] = useState<TabId | undefined>(
    body.kind === 'tabs' ? (body.defaultSelectedId ?? firstTabId) : undefined,
  );

  const headerActions = renderPageActions({ action, actions, status, freshness, scopeControl });
  const headerTitle = renderWorkspaceTitle(title, breadcrumbs);
  const hasBreadcrumbs = breadcrumbs !== undefined && breadcrumbs.length > 0;

  if (body.kind === 'route-tabs') {
    const items: ReadonlyArray<PageNavigationItem<TabId>> = body.tabs.map((tab) => ({
      id: tab.id,
      label: tab.label,
      href: tab.href,
    }));

    const bleed = body.bleed ?? 'full';

    return (
      <PageLayout
        title={headerTitle}
        showBreadcrumb={hasBreadcrumbs}
        actions={headerActions}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
        navigation={{
          label: body.label,
          items,
          selectedId: body.selectedId,
          onNavigate: (item) => {
            body.onNavigate?.(item.id);
          },
        }}
      >
        <div data-mechane-page="workspace" {...stylex.props(styles.body)}>
          <div data-mechane-block="surface" data-mechane-bleed={bleed} {...stylex.props(styles.body)}>
            {wrapSurface(body.outlet, bleed)}
          </div>
        </div>
      </PageLayout>
    );
  }

  if (body.kind !== 'tabs') {
    return (
      <PageLayout
        title={headerTitle}
        showBreadcrumb={hasBreadcrumbs}
        actions={headerActions}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
      >
        <div data-mechane-page="workspace" {...stylex.props(styles.body)}>
          {renderSurfaceBody(body)}
        </div>
      </PageLayout>
    );
  }

  const activeId = body.selectedId ?? localTabId ?? body.tabs[0].id;
  const activeTab = body.tabs.find((tab) => tab.id === activeId) ?? body.tabs[0];
  const hasRouteTabs = body.tabs.every((tab) => tab.href !== undefined);

  if (hasRouteTabs) {
    const items: ReadonlyArray<PageNavigationItem<TabId>> = body.tabs.map((tab) => ({
      id: tab.id,
      label: tab.label,
      href: tab.href ?? '#',
    }));

    return (
      <PageLayout
        title={headerTitle}
        showBreadcrumb={hasBreadcrumbs}
        actions={headerActions}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
        navigation={{
          label: body.label,
          items,
          selectedId: activeTab.id,
          onNavigate: (item) => {
            if (body.selectedId === undefined) {
              setLocalTabId(item.id);
            }

            body.onSelectTab?.(item.id);
          },
        }}
      >
        <div data-mechane-page="workspace" {...stylex.props(styles.body)}>
          {renderSurfaceBody(activeTab.content)}
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={headerTitle}
      showBreadcrumb={hasBreadcrumbs}
      actions={headerActions}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <div data-mechane-page="workspace" {...stylex.props(styles.body)}>
        <Tabs.Root<TabId>
          value={activeTab.id}
          onValueChange={(next) => {
            if (next === null) {
              return;
            }

            if (body.selectedId === undefined) {
              setLocalTabId(next);
            }

            body.onSelectTab?.(next);
          }}
        >
          <div {...stylex.props(styles.tabBar)}>
            <Tabs.List aria-label={body.label}>
              {body.tabs.map((tab) => (
                <Tabs.Tab key={tab.id} value={tab.id}>
                  {tab.label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </div>
          <Tabs.Panel value={activeTab.id} {...stylex.props(styles.tabPanel)}>
            {renderSurfaceBody(activeTab.content)}
          </Tabs.Panel>
        </Tabs.Root>
      </div>
    </PageLayout>
  );
}

export type WorkspacePagePlaceholderProps = {
  /** Approximate title width while the route or shell resolves (default: `"16ch"`). */
  readonly titleWidth?: string | undefined;
  readonly placeholder?: ReactNode;
  readonly bleed?: SurfaceBleed | undefined;
};

/** Zero-CLS cold-start placeholder matching `WorkspacePage` header and body geometry before routes resolve. */
export function WorkspacePagePlaceholder({
  titleWidth = '16ch',
  placeholder,
  bleed = 'inset',
}: WorkspacePagePlaceholderProps): ReactNode {
  return (
    <PageLayout title={<SkeletonText width={titleWidth} />}>
      <div data-mechane-page="workspace" {...stylex.props(styles.body)}>
        {placeholder !== undefined && placeholder !== null && wrapSurface(placeholder, bleed)}
      </div>
    </PageLayout>
  );
}
