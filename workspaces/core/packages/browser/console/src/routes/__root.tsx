import { TextLink } from '@mechane-ai/elements';
import { EmptyState, LoadingScope, Toaster } from '@mechane-ai/elements/feedback';
import { SkipLink } from '@mechane-ai/elements/navigation';
import { ClientOnly, createRootRoute, HeadContent, Scripts, useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ConsoleRoute } from '../console-route.tsx';
import { ConsoleEntrance, ConsolePending } from '../entrance.tsx';
import css from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { property: 'csp-nonce' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'mechane Console' },
    ],
    links: [
      { rel: 'stylesheet', href: css },
      ...(import.meta.env.DEV ? [{ rel: 'stylesheet', href: '/console/virtual:stylex.css' }] : []),
    ],
    scripts: import.meta.env.DEV ? [{ type: 'module', src: '/console/@id/virtual:stylex:runtime' }] : [],
  }),
  shellComponent: Root,
  component: ConsoleRoute,
  notFoundComponent: () => (
    <ConsoleEntrance>
      <EmptyState title="Page not found" action={<TextLink href="/console">Open the console</TextLink>} />
    </ConsoleEntrance>
  ),
});

function Root({ children }: { readonly children: ReactNode }): ReactNode {
  const location = useRouterState({ select: (state) => state.location });
  const [restoration, setRestoration] = useState(0);
  const loadingIdentity = JSON.stringify([location.href, restoration]);

  useEffect(() => {
    function onPageTransition(event: PageTransitionEvent): void {
      if (event.persisted) {
        flushSync(() => setRestoration((previous) => previous + 1));
      }
    }

    globalThis.addEventListener('pagehide', onPageTransition);
    globalThis.addEventListener('pageshow', onPageTransition);

    return () => {
      globalThis.removeEventListener('pagehide', onPageTransition);
      globalThis.removeEventListener('pageshow', onPageTransition);
    };
  }, []);

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <SkipLink href="#main">Skip to content</SkipLink>
        <LoadingScope identity={loadingIdentity}>
          <ClientOnly fallback={<ConsolePending />}>
            {children}
            <Toaster />
          </ClientOnly>
        </LoadingScope>
        <Scripts />
      </body>
    </html>
  );
}
