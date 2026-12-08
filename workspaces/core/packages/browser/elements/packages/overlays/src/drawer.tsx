import * as stylex from '@stylexjs/stylex';
import * as SDK from '@ui-sdk/react/drawer';
import { createContext, useContext } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { accessibility } from '../../foundations/src/accessibility.ts';
import { overlayStyles } from '../../foundations/src/overlay-styles.ts';
import { mergeStyles } from '../../foundations/src/style-composition.ts';
import type { PlacementStyle } from '../../foundations/src/style-composition.ts';
import { colors, typography } from '../../foundations/src/tokens.stylex.ts';
import { withOverlayPortal } from './overlay-root.tsx';
import type { OpenProps } from './overlay-root.tsx';

type DrawerSide = 'left' | 'right';

const DrawerSideContext = createContext<DrawerSide>('left');

const styles = stylex.create({
  popup: {
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: 0,
    maxWidth: '100vw',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontWeight: typography.regularWeight,
    WebkitFontSmoothing: 'antialiased',
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    overflowWrap: 'anywhere',
    outlineWidth: 0,
  },
});

const sideStyles = stylex.create<Record<DrawerSide, stylex.CSSProperties>>({
  left: { borderRightWidth: 1, borderRightStyle: 'solid', borderRightColor: colors.line },
  right: { borderLeftWidth: 1, borderLeftStyle: 'solid', borderLeftColor: colors.line },
});

function Root({
  side = 'left',
  ...props
}: OpenProps<Omit<SDK.DrawerProps, 'side' | 'snapPoints' | 'snapPoint' | 'defaultSnapPoint' | 'onSnapPointChange'>> & {
  /** Edge the sheet opens from; use "right" for transient inspectors over the current screen. */
  readonly side?: DrawerSide;
}): ReactNode {
  return (
    <DrawerSideContext value={side}>
      <SDK.Drawer {...props} side={side} />
    </DrawerSideContext>
  );
}

function Backdrop({ className, style, ...props }: ComponentProps<typeof SDK.DrawerBackdrop>): ReactNode {
  return (
    <SDK.DrawerBackdrop
      {...props}
      {...mergeStyles<SDK.DrawerBackdropState>({ className, style, styles: stylex.props(overlayStyles.backdrop) })}
    />
  );
}

function Popup({
  className,
  style,
  xstyle,
  ...props
}: ComponentProps<typeof SDK.DrawerContent> & { readonly xstyle?: PlacementStyle }): ReactNode {
  const side = useContext(DrawerSideContext);

  return (
    <SDK.DrawerContent
      {...props}
      {...mergeStyles<SDK.DrawerContentState>({
        className,
        style,
        styles: stylex.props(styles.popup, sideStyles[side], xstyle),
      })}
    />
  );
}

function Title({
  className,
  style,
  isVisuallyHidden = false,
  ...props
}: ComponentProps<typeof SDK.DrawerTitle> & { readonly isVisuallyHidden?: boolean }): ReactNode {
  return (
    <SDK.DrawerTitle
      {...props}
      {...mergeStyles({
        className,
        style,
        styles: stylex.props(overlayStyles.title, isVisuallyHidden && accessibility.hidden),
      })}
    />
  );
}

function Description({ className, style, ...props }: ComponentProps<typeof SDK.DrawerDescription>): ReactNode {
  return (
    <SDK.DrawerDescription
      {...props}
      {...mergeStyles({ className, style, styles: stylex.props(overlayStyles.description) })}
    />
  );
}

export const Drawer = {
  createController: SDK.createDrawerController,
  Root: withOverlayPortal(Root),
  Trigger: SDK.DrawerTrigger,
  Backdrop,
  Popup,
  Title,
  Description,
  Close: SDK.DrawerClose,
};
