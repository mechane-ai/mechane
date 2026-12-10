import { Button, Heading, Muted, Stack, TextLink } from '@mechane-ai/elements';
import { ReadView } from '@mechane-ai/elements/feedback';
import { FocusPage } from '@mechane-ai/elements/layout';
import { SkipLink } from '@mechane-ai/elements/navigation';
import { signInPath } from '@mechane/protocol';
import type { ReactNode } from 'react';

export function ConsoleEntrance({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <>
      <SkipLink href="#main">Skip to content</SkipLink>
      <FocusPage>
        <strong>mechane</strong>
        {children}
      </FocusPage>
    </>
  );
}

export function ConsolePending(): ReactNode {
  return (
    <>
      <SkipLink href="#main">Skip to content</SkipLink>
      <FocusPage>
        <ReadView
          read={{ status: 'pending' }}
          label="Opening your workspace"
          placeholder={<Muted>Opening workspace…</Muted>}
          render={() => null}
        />
      </FocusPage>
    </>
  );
}

export function Welcome({ returnTo = '/console' }: { readonly returnTo?: string }): ReactNode {
  return (
    <ConsoleEntrance>
      <Stack>
        <Stack isCompact>
          <Heading>Run your agents on mechane</Heading>
          <Muted>Use the Claude Managed Agents SDK to start sessions and schedule work.</Muted>
        </Stack>
        <Button variant="solid" render={<a href={signInPath({ returnTo })} />}>
          Continue with GitHub →
        </Button>
        <TextLink href="https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/migrate-managed-agents.md">
          Migrate from Claude Managed Agents
        </TextLink>
      </Stack>
    </ConsoleEntrance>
  );
}
