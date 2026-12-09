import * as stylex from '@stylexjs/stylex';
import { Children, useRef } from 'react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';
import { RouteLink } from '../../core/src/index.ts';
import { headerStyles } from '../../foundations/src/header-styles.ts';
import { colors, spacing } from '../../foundations/src/tokens.stylex.ts';
import { isCurrentPageClick } from './current-page-click.ts';
import { tabStyles } from './tab-styles.ts';

const styles = stylex.create({
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'stretch',
    minWidth: 0,
    flexShrink: 0,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.line,
  },
  navigation: { borderBottomWidth: 0, flex: '1 1 auto', maxWidth: '100%' },
  actions: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginInlineStart: 'auto',
    minWidth: 0,
    maxWidth: '100%',
    boxSizing: 'border-box',
  },
  actionsSlot: {
    'display': 'flex',
    'alignItems': 'center',
    'flexWrap': 'wrap',
    'gap': spacing.sm,
    'minWidth': 0,
    'maxWidth': '100%',
    ':empty': { display: 'none' },
  },
  emptyHidden: { ':empty': { display: 'none' } },
});

export type PageNavigationItem<ItemId extends string = string> = {
  readonly id: ItemId;
  readonly label: string;
  readonly href: string;
};

export type PageNavigationProps<ItemId extends string = string> = {
  readonly items: ReadonlyArray<PageNavigationItem<ItemId>>;
  readonly selectedId: ItemId;
  readonly onNavigate?: (item: PageNavigationItem<ItemId>) => void;
  readonly label?: string;
  readonly actions?: ReactNode;
  readonly actionsSlotRef?: Ref<HTMLDivElement> | undefined;
};

export type PageNavigationPlaceholderProps = {
  readonly items: ReadonlyArray<Pick<PageNavigationItem, 'id' | 'label'>>;
  readonly actions?: ReactNode;
};

export type PageTabBarItem<Item extends string = string> = { readonly id: Item; readonly label: string };

export type PageTabBarProps<Item extends string = string> = {
  readonly label: string;
  readonly items: ReadonlyArray<PageTabBarItem<Item>>;
  readonly selectedId: Item;
  readonly onSelect: (id: Item) => void;
  readonly actions?: ReactNode;
  readonly idPrefix?: string | undefined;
  readonly actionsSlotRef?: Ref<HTMLDivElement> | undefined;
};

export function PageTabBar<Item extends string>({
  label,
  items,
  selectedId,
  onSelect,
  actions,
  idPrefix,
  actionsSlotRef,
}: PageTabBarProps<Item>): ReactNode {
  const tabRefs = useRef<Map<Item, HTMLButtonElement>>(new Map());
  const hasActions = Children.toArray(actions).length > 0;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const count = items.length;

    if (count === 0) {
      return;
    }

    let nextIndex: number | undefined = undefined;

    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex === undefined) {
      return;
    }

    const nextItem = items[nextIndex];

    if (nextItem === undefined) {
      return;
    }

    event.preventDefault();
    onSelect(nextItem.id);
    tabRefs.current.get(nextItem.id)?.focus();
  }

  return (
    <div data-mechane-tab-bar="top" {...stylex.props(styles.row)}>
      <div role="tablist" aria-label={label} {...stylex.props(tabStyles.list, styles.navigation)}>
        {items.map((item, index) => {
          const isSelected = item.id === selectedId;

          return (
            <button
              key={item.id}
              ref={(element) => {
                if (element === null) {
                  tabRefs.current.delete(item.id);
                } else {
                  tabRefs.current.set(item.id, element);
                }
              }}
              type="button"
              role="tab"
              id={idPrefix === undefined ? undefined : `${idPrefix}-tab-${item.id}`}
              aria-controls={idPrefix === undefined ? undefined : `${idPrefix}-panel-${item.id}`}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelect(item.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              {...stylex.props(tabStyles.item)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {hasActions ? (
        <div {...stylex.props(headerStyles.row, styles.actions)}>
          {actions}
          {actionsSlotRef !== undefined && <div ref={actionsSlotRef} {...stylex.props(styles.actionsSlot)} />}
        </div>
      ) : (
        actionsSlotRef !== undefined && (
          <div ref={actionsSlotRef} {...stylex.props(headerStyles.row, styles.actions, styles.emptyHidden)} />
        )
      )}
    </div>
  );
}

export function PageNavigationPlaceholder({ items, actions }: PageNavigationPlaceholderProps): ReactNode {
  return (
    <div aria-hidden inert data-mechane-tab-bar="top" {...stylex.props(styles.row)}>
      <div {...stylex.props(tabStyles.list, styles.navigation)}>
        {items.map((item) => (
          <span key={item.id} {...stylex.props(tabStyles.item)}>
            {item.label}
          </span>
        ))}
      </div>
      {Children.toArray(actions).length > 0 && <div {...stylex.props(headerStyles.row, styles.actions)}>{actions}</div>}
    </div>
  );
}

export function PageNavigation<ItemId extends string>({
  items,
  selectedId,
  onNavigate,
  label = 'Page sections',
  actions,
  actionsSlotRef,
}: PageNavigationProps<ItemId>): ReactNode {
  const hasActions = Children.toArray(actions).length > 0;

  return (
    <div data-mechane-tab-bar="top" {...stylex.props(styles.row)}>
      <nav aria-label={label} {...stylex.props(tabStyles.list, styles.navigation)}>
        {items.map((item) => (
          <RouteLink
            key={item.id}
            href={item.href}
            aria-current={item.id === selectedId ? 'page' : undefined}
            {...stylex.props(tabStyles.item)}
            onClick={(event) => {
              if (onNavigate === undefined || event.defaultPrevented || !isCurrentPageClick(event)) {
                return;
              }

              event.preventDefault();
              onNavigate(item);
            }}
          >
            {item.label}
          </RouteLink>
        ))}
      </nav>
      {hasActions ? (
        <div {...stylex.props(headerStyles.row, styles.actions)}>
          {actions}
          {actionsSlotRef !== undefined && <div ref={actionsSlotRef} {...stylex.props(styles.actionsSlot)} />}
        </div>
      ) : (
        actionsSlotRef !== undefined && (
          <div ref={actionsSlotRef} {...stylex.props(headerStyles.row, styles.actions, styles.emptyHidden)} />
        )
      )}
    </div>
  );
}
