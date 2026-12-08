import { UnsafePageLayout, UnsafeTableQueryFrame, useUnsafeCollectionControls } from '@mechane-ai/elements/unsafe';
import { listFilters, listQuery } from '@mechane/console-data';
import type { ListKind, ListQuery } from '@mechane/console-data';
import { useNavigate } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import type { ConsoleLocation } from './types.ts';

const listLabels = { agents: 'agents', sessions: 'sessions', sessionEvidence: 'captures' } satisfies Record<
  ListKind,
  string
>;

type ListPageProps<Item extends string> = Omit<ComponentProps<typeof UnsafePageLayout<Item>>, 'reason'> & {
  readonly kind: ListKind;
  readonly location: ConsoleLocation;
  readonly showQuery?: boolean;
};

export function ListPage<Item extends string>({
  kind,
  location,
  showQuery = true,
  actions,
  navigation,
  children,
  ...layout
}: ListPageProps<Item>): ReactNode {
  const navigate = useNavigate();
  const { filter } = listQuery(kind, location);
  const defaultValue = kind === 'agents' ? 'active' : '';

  function update(change: ListQuery): void {
    void navigate({
      to: '.',
      replace: true,
      resetScroll: false,
      search: (previous) => {
        const next = { ...previous, ...change };
        delete next.page;

        if (next.search === '') {
          delete next.search;
        }

        if (next.filter === '' || next.filter === defaultValue) {
          delete next.filter;
        }

        return next;
      },
      state: (previous) => ({ ...previous, managedPages: [] }),
    });
  }

  const controls = useUnsafeCollectionControls({
    label: `Search and filter ${listLabels[kind]}`,
    isReady: true,
    search: {
      label: `Search ${listLabels[kind]}`,
      value: location.search ?? '',
      onChange: (search) => update({ search }),
    },
    filters: [
      {
        id: 'status',
        label: 'Status',
        value: filter ?? defaultValue,
        defaultValue,
        options: [
          ...(defaultValue === '' ? [{ value: '', label: 'All' }] : []),
          ...listFilters[kind].map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })),
        ],
        onChange: (value) => update({ filter: value }),
      },
    ],
  });

  if (!showQuery) {
    return (
      <UnsafePageLayout
        reason="Console list pages compose custom back links, route tabs, and query controls"
        {...layout}
        actions={actions}
        navigation={navigation}
      >
        {children}
      </UnsafePageLayout>
    );
  }

  const isFiltered = Boolean(location.search?.trim()) || (filter ?? defaultValue) !== defaultValue;

  return (
    <UnsafeTableQueryFrame
      reason="Coordinates URL-backed search and status filter state across Console list views"
      search
      filters
      isFiltered={isFiltered}
    >
      <UnsafePageLayout
        reason="Console list pages compose server-paged TableQueryFrame controls, custom back links, and route tabs"
        {...layout}
        actions={
          <>
            {controls.actions}
            {actions}
          </>
        }
        navigation={navigation}
      >
        {controls.chips}
        {children}
      </UnsafePageLayout>
    </UnsafeTableQueryFrame>
  );
}
