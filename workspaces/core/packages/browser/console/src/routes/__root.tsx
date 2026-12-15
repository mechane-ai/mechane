import { readingSurface } from '@mechane-ai/elements/layout';
import css from '@mechane-ai/elements/styles.css?url';
import { ClientOnly, createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ConsoleRoute } from '../console-route.tsx';
import { ConsoleEntrance, ConsolePending } from '../entrance.tsx';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { property: 'csp-nonce' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'mechane Console' },
    ],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  shellComponent: Root,
  component: ConsoleRoute,
  notFoundComponent: () => (
    <ConsoleEntrance
      title="Page not found"
      actions={[{ kind: 'navigation', label: 'Open the console', href: '/console' }]}
      body={{
        kind: 'single',
        surface: readingSurface({ sections: [{ body: 'Check the address or return to your workspace.' }] }),
      }}
    />
  ),
});

function Root({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <ClientOnly fallback={<ConsolePending />}>{children}</ClientOnly>
        <Scripts />
      </body>
    </html>
  );
}
