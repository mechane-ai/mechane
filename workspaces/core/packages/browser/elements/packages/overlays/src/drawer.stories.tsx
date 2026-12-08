import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { Button, Row, Stack, TextLink } from '../../core/src/index.ts';
import { spacing } from '../../foundations/src/tokens.stylex.ts';
import { Drawer } from './drawer.tsx';

const styles = stylex.create({
  content: { width: 240, maxWidth: '100%', boxSizing: 'border-box', padding: spacing.xl },
  sizedContent: { boxSizing: 'border-box', padding: spacing.xl },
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
          'Supported. Drawer.Root opens a left-edge or right-edge region through Trigger, controlled by side (default "left"). Backdrop covers the page while Popup displays the panel. Popup accepts an optional size preset ("sm", "md", or "lg", capped at 100vw) and clips horizontal overflow so wide content stays inside the sheet; omit size when the content supplies its own width. Title and Description name it, and Close dismisses it. Use Drawer.createController to connect an external Trigger to Root. Keep unrelated screen content outside the modal root. AppShell already composes this family for phone navigation. Use AppShell for application navigation, Dialog for a centered decision, RecordPage for record detail that needs a shareable URL, and Workbench for a persistent split view; use Drawer with side="right" for transient edge sheets and inspectors. Keep Title visually hidden only when the visible context already names the region.',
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

export const RightEdge: Story = {
  render: () => (
    <Drawer.Root side="right">
      <Drawer.Trigger render={<Button />}>Inspect item</Drawer.Trigger>
      <Drawer.Backdrop />
      <Drawer.Popup size="md">
        <div {...stylex.props(styles.sizedContent)}>
          <Stack>
            <Drawer.Title>Item inspector</Drawer.Title>
            <Drawer.Description>Transient edge sheet over the current view.</Drawer.Description>
            <Drawer.Close render={<Button />}>Close inspector</Drawer.Close>
          </Stack>
        </div>
      </Drawer.Popup>
    </Drawer.Root>
  ),
};

const drawerSizes = [
  { size: 'sm', label: 'Small (400px)', trigger: 'Open small drawer' },
  { size: 'md', label: 'Medium (560px)', trigger: 'Open medium drawer' },
  { size: 'lg', label: 'Large (760px)', trigger: 'Open large drawer' },
] as const;

export const Sizes: Story = {
  render: () => (
    <Row>
      {drawerSizes.map((preset) => (
        <Drawer.Root key={preset.size} side="right">
          <Drawer.Trigger render={<Button />}>{preset.trigger}</Drawer.Trigger>
          <Drawer.Backdrop />
          <Drawer.Popup size={preset.size}>
            <div {...stylex.props(styles.sizedContent)}>
              <Stack>
                <Drawer.Title>{preset.label}</Drawer.Title>
                <Drawer.Description>
                  Width preset capped at the viewport width with horizontal overflow hidden.
                </Drawer.Description>
                <Drawer.Close render={<Button />}>Close</Drawer.Close>
              </Stack>
            </div>
          </Drawer.Popup>
        </Drawer.Root>
      ))}
    </Row>
  ),
};
