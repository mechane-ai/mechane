import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { Button, Stack, TextLink } from '../../core/src/index.ts';
import { spacing } from '../../foundations/src/tokens.stylex.ts';
import { Drawer } from './drawer.tsx';

const styles = stylex.create({
  content: { width: 240, maxWidth: '100%', boxSizing: 'border-box', padding: spacing.xl },
});

const meta = {
  title: 'Overlays/Drawer',
  component: Drawer.Root,
  subcomponents: {
    Trigger: Drawer.Trigger,
    Backdrop: Drawer.Backdrop,
    Popup: Drawer.Popup,
    Title: Drawer.Title,
    Description: Drawer.Description,
    Close: Drawer.Close,
  },
  parameters: {
    docs: {
      description: {
        component:
          'Supported. Drawer.Root opens a left-edge navigation sheet through Trigger. Backdrop covers the page while Popup displays the panel and clips horizontal overflow. Title and Description name it, and Close dismisses it. Use Drawer.createController to connect an external Trigger to Root. Keep unrelated screen content outside the modal root. AppShell already composes Drawer for phone navigation; use Dialog for a centered decision. Right-edge slide-out drawers and pop-out inspectors are NOT a Mechane pattern — clicking a record in a collection must navigate deeper to a full-page RecordPage with a shareable URL. Keep Title visually hidden only when the visible context already names the region.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Recommended: Story = {
  render: () => (
    <Drawer.Root>
      <Drawer.Trigger render={<Button />}>Open collection navigation</Drawer.Trigger>
      <Drawer.Backdrop />
      <Drawer.Popup>
        <div {...stylex.props(styles.content)}>
          <Stack>
            <Drawer.Title>Collection navigation</Drawer.Title>
            <Drawer.Description>Choose an area to continue.</Drawer.Description>
            <TextLink href="#active-items">Active items</TextLink>
            <TextLink href="#archive">Archive</TextLink>
            <Drawer.Close render={<Button />}>Close navigation</Drawer.Close>
          </Stack>
        </div>
      </Drawer.Popup>
    </Drawer.Root>
  ),
};
