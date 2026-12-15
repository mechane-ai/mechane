import { detailItems, detailsSurface } from '@mechane-ai/elements/collections';
import { FocusPage, MechaneApp, readingSurface } from '@mechane-ai/elements/layout';
import type { FocusPageProps } from '@mechane-ai/elements/layout';
import { signInPath } from '@mechane/protocol';
import type { ReactNode } from 'react';

export function ConsoleEntrance(props: FocusPageProps & { readonly title: string }): ReactNode {
  return (
    <MechaneApp
      name="mechane"
      areas={[{ id: 'workspace', label: 'Workspace', icon: null, href: '/console', groups: [] }]}
      route={{ key: props.title, areaId: null, title: props.title }}
    >
      <FocusPage {...props} />
    </MechaneApp>
  );
}

export function ConsolePending(): ReactNode {
  return (
    <ConsoleEntrance
      title="mechane"
      read={{ status: 'pending', resourceKey: 'viewer' }}
      body={{ kind: 'single', surface: readingSurface({ sections: [] }) }}
    />
  );
}

export function Welcome({ returnTo = '/console' }: { readonly returnTo?: string }): ReactNode {
  return (
    <ConsoleEntrance
      title="mechane"
      actions={[
        { kind: 'navigation', label: 'Continue with GitHub', href: signInPath({ returnTo }), emphasis: 'primary' },
      ]}
      body={{
        kind: 'single',
        surface: readingSurface({
          sections: [{ body: 'Run agents, start sessions and schedule work with the Claude Managed Agents SDK.' }],
        }),
        properties: detailsSurface({
          fields: [
            detailItems.link(
              'Guide',
              'Migrate from Claude Managed Agents',
              'https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/migrate-managed-agents.md',
            ),
          ],
        }),
      }}
    />
  );
}
