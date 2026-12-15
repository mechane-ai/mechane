import { Collapsible, Muted, Stack } from '@mechane-ai/elements';
import { Details, detailItems } from '@mechane-ai/elements/collections';
import type { ConsoleData } from '@mechane/console-data';
import { useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

export function DataStatus({ data }: { readonly data: ConsoleData }): ReactNode {
  const counts = useSyncExternalStore(data.diagnostics.subscribe, data.diagnostics.read);
  const subscribe = useCallback((notify: () => void) => data.subscribeHealth(notify), [data]);
  const read = useCallback(() => data.readHealth(), [data]);
  const health = useSyncExternalStore(subscribe, read);
  const storage = health.issue?.message ?? (health.isDisposed ? 'Storage owner closed' : 'wa-sqlite / OPFS available');

  return (
    <Collapsible.Root>
      <Collapsible.Trigger>Data status</Collapsible.Trigger>
      <Collapsible.Panel>
        <Stack isCompact>
          <Details
            items={[
              detailItems.text('Storage', storage),
              detailItems.text('Active reads in this tab', counts.active),
              detailItems.text('Refreshing', counts.refreshing),
              detailItems.text('Failed reads', counts.failed),
            ]}
          />
          {counts.failed > 0 && <Muted>Retry failed reads on the affected page.</Muted>}
        </Stack>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
