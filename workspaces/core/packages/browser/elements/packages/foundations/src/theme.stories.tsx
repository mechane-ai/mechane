import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { Button, Row, Stack, Status, Text } from '../../core/src/index.ts';
import { Panel } from '../../core/src/surfaces.tsx';
import { Checkbox, Field, Input } from '../../forms/src/index.ts';
import { themeProps, ThemeProvider, useTheme } from './theme.tsx';

const meta = {
  title: 'Foundations/Color scheme',
  parameters: {
    docs: {
      description: {
        component:
          'Supported. Spread themeProps.light or themeProps.dark onto the document root. All token roles use that explicit color scheme, including native controls, charts, syntax, and portaled overlays. Light is the default. Theme selection and persistence belong to the application. A local themed subtree is useful for a preview, but its portals still inherit their destination; theme the document root for a complete application.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Dark: Story = {
  render: () => (
    <div {...themeProps.dark}>
      <Panel>
        <Stack>
          <Text>Dark uses the same geometry and semantic color roles as light.</Text>
          <Field.Root>
            <Field.Label>Workspace name</Field.Label>
            <Input defaultValue="Research workspace" />
          </Field.Root>
          <Field.Root>
            <Field.Label>
              <Checkbox.Root defaultChecked>
                <Checkbox.Indicator />
              </Checkbox.Root>{' '}
              Include archived records
            </Field.Label>
          </Field.Root>
          <Status tone="negative" role="alert">
            The refresh failed. Your current results remain available.
          </Status>
          <Row>
            <Button variant="solid">Save changes</Button>
            <Button variant="outline">Cancel</Button>
          </Row>
        </Stack>
      </Panel>
    </div>
  ),
};

function ThemeControls(): ReactNode {
  const { preference, resolved, setPreference } = useTheme();

  return (
    <Stack>
      <Text>
        Preference: {preference} · Resolved: {resolved}
      </Text>
      <Row>
        <Button variant={preference === 'system' ? 'solid' : 'outline'} onClick={() => setPreference('system')}>
          System
        </Button>
        <Button variant={preference === 'light' ? 'solid' : 'outline'} onClick={() => setPreference('light')}>
          Light
        </Button>
        <Button variant={preference === 'dark' ? 'solid' : 'outline'} onClick={() => setPreference('dark')}>
          Dark
        </Button>
      </Row>
    </Stack>
  );
}

export const Provider: Story = {
  render: () => (
    <ThemeProvider storageKey="storybook-mechane-theme" defaultPreference="light">
      <ThemeControls />
    </ThemeProvider>
  ),
};
