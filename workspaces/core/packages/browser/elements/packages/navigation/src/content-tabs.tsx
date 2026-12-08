import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Tabs } from './tabs.tsx';

const styles = stylex.create({
  root: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    overflowY: 'auto',
    paddingTop: 0,
  },
});

export type ContentTab<TabId extends string = string> = {
  readonly id: TabId;
  readonly label: string;
  readonly content: ReactNode;
};

export type ContentTabsProps<TabId extends string = string> = {
  readonly label: string;
  readonly items: ReadonlyArray<ContentTab<TabId>>;
  readonly selectedId?: TabId | undefined;
  readonly defaultSelectedId?: TabId | undefined;
  readonly onSelectTab?: ((tabId: TabId) => void) | undefined;
};

export function ContentTabs<TabId extends string = string>(props: ContentTabsProps<TabId>): ReactNode {
  const [localId, setLocalId] = useState<TabId | undefined>(props.defaultSelectedId ?? props.items[0]?.id);
  const activeId = props.selectedId ?? localId ?? props.items[0]?.id;
  const selected = props.items.find((item) => item.id === activeId) ?? props.items[0];

  return (
    <Tabs.Root<TabId>
      value={selected?.id ?? null}
      onValueChange={(value) => {
        if (value === null) {
          return;
        }

        if (props.selectedId === undefined) {
          setLocalId(value);
        }

        props.onSelectTab?.(value);
      }}
      {...stylex.props(styles.root)}
    >
      <Tabs.List aria-label={props.label}>
        {props.items.map((item) => (
          <Tabs.Tab key={item.id} value={item.id}>
            {item.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {selected !== undefined && (
        <Tabs.Panel key={selected.id} value={selected.id} {...stylex.props(styles.panel)}>
          {selected.content}
        </Tabs.Panel>
      )}
    </Tabs.Root>
  );
}
