import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, RouteLink } from '../../core/src/index.ts';
import { spacing } from '../../foundations/src/tokens.stylex.ts';
import { isCurrentPageClick } from '../../navigation/src/index.ts';
import type { PageNavigationItem } from '../../navigation/src/index.ts';
import { Tabs } from '../../navigation/src/tabs.tsx';
import { PageInset } from './page-inset.tsx';
import { PageLayout } from './page-layout.tsx';

const styles = stylex.create({
  body: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
  block: { minWidth: 0 },
  tabBar: { flexShrink: 0 },
  tabPanel: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0, paddingTop: 0 },
  actionRow: { display: 'flex', alignItems: 'center', gap: spacing.xs },
});

/**
 * Typed page-header action for `WorkspacePage` and `RecordPage.View`. Manual Refresh buttons are intentionally
 * excluded; live reads update automatically and failed reads expose Retry inline.
 */
export type PageAction =
  | {
      readonly kind: 'create';
      readonly label: string;
      readonly onAction: () => void;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    }
  | {
      readonly kind: 'navigate';
      readonly label: string;
      readonly href: string;
      readonly onNavigate?: (() => void) | undefined;
    }
  | {
      readonly kind: 'export';
      readonly label: string;
      readonly onAction: () => void;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    }
  | {
      readonly kind: 'action';
      readonly label: string;
      readonly onAction: () => void;
      readonly tone?: 'neutral' | 'danger' | undefined;
      readonly isDisabled?: boolean | undefined;
      readonly isPending?: boolean | undefined;
    };

/**
 * Surface bleed mode: `full` spans edge-to-edge (collections, tables), `inset` applies standard page padding (charts,
 * forms).
 */
export type SurfaceBleed = 'full' | 'inset';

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

/**
 * Closed body union for `WorkspacePage`. Caps each screen to 1 primary surface (or 1 summary strip + 1 surface) and
 * requires `tabs` (`>= 2`) for multi-view destinations.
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
    };

export type WorkspacePageProps<TabId extends string = string> = {
  readonly title: string;
  readonly body: WorkspaceBody<TabId>;
  readonly action?: PageAction | undefined;
  readonly scrollRestorationId?: string | undefined;
};

const FORBIDDEN_REFRESH_WORDS: ReadonlySet<string> = new Set(['refresh', 'reload', 'refetch']);
const REFRESH_LABEL_WORDS_MAX = 2;

function isForbiddenRefreshLabel(label: string): boolean {
  const words = label
    .trim()
    .toLowerCase()
    .split(' ')
    .filter((word) => word.length > 0);

  const first = words[0] ?? '';

  return words.length <= REFRESH_LABEL_WORDS_MAX && FORBIDDEN_REFRESH_WORDS.has(first);
}

function assertNotRefreshAction(action: PageAction): void {
  if (isForbiddenRefreshLabel(action.label)) {
    throw new Error(
      `WorkspacePage action "${action.label}" looks like a manual Refresh button. Live data updates automatically; show Retry only inside an inline failure state.`,
    );
  }
}

export function renderPageAction(action: PageAction | undefined): ReactNode {
  if (action === undefined) {
    return undefined;
  }

  assertNotRefreshAction(action);

  if (action.kind === 'navigate') {
    return (
      <div {...stylex.props(styles.actionRow)}>
        <RouteLink
          href={action.href}
          onClick={(event) => {
            if (action.onNavigate === undefined || event.defaultPrevented || !isCurrentPageClick(event)) {
              return;
            }

            event.preventDefault();
            action.onNavigate();
          }}
        >
          {action.label}
        </RouteLink>
      </div>
    );
  }

  const variant = action.kind === 'create' ? 'solid' : 'outline';
  const tone = action.kind === 'action' ? action.tone : undefined;

  return (
    <div {...stylex.props(styles.actionRow)}>
      <Button
        variant={variant}
        {...(tone !== undefined && { tone })}
        density="compact"
        {...(action.isDisabled !== undefined && { disabled: action.isDisabled })}
        {...(action.isPending !== undefined && { isPending: action.isPending })}
        onClick={() => action.onAction()}
      >
        {action.label}
      </Button>
    </div>
  );
}

function renderSurfaceBody(body: WorkspaceSurfaceBody): ReactNode {
  const bleed = body.bleed ?? 'inset';
  const surfaceNode = bleed === 'inset' ? <PageInset>{body.surface}</PageInset> : body.surface;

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

/**
 * Primary shell for overviews, analytics, and multi-view workspaces. Enforces editorial restraint structurally: at most
 * 1 primary surface (optionally paired with 1 summary strip), or a built-in tab bar (`>= 2` tabs) where each tab holds
 * 1 focused view.
 */
export function WorkspacePage<TabId extends string = string>({
  title,
  body,
  action,
  scrollRestorationId,
}: WorkspacePageProps<TabId>): ReactNode {
  const firstTabId = body.kind === 'tabs' ? body.tabs[0].id : undefined;

  const [localTabId, setLocalTabId] = useState<TabId | undefined>(
    body.kind === 'tabs' ? (body.defaultSelectedId ?? firstTabId) : undefined,
  );

  const headerAction = renderPageAction(action);

  if (body.kind !== 'tabs') {
    return (
      <PageLayout
        title={title}
        actions={headerAction}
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
        title={title}
        actions={headerAction}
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
      title={title}
      actions={headerAction}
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
