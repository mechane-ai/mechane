import * as stylex from '@stylexjs/stylex';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { colors, controls, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { frameConditions } from './frame.stylex.ts';
import { Resizable } from './resizable.tsx';

const styles = stylex.create({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100dvh',
    maxHeight: '100%',
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    containerType: 'inline-size',
    containerName: 'workbench',
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.regularWeight,
    WebkitFontSmoothing: 'antialiased',
  },
  header: {
    minWidth: 0,
    flexShrink: 0,
    paddingBlock: spacing.lg,
    paddingInline: spacing.xl,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.line,
  },
  body: { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, overflow: 'clip' },
  scroll: {
    'overflowY': 'auto',
    'overscrollBehaviorY': 'contain',
    'flex': 1,
    'minWidth': 0,
    'minHeight': 0,
    'outlineStyle': 'none',
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  footer: {
    flexShrink: 0,
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  split: { position: 'relative' },
  pane: { display: 'flex', flexDirection: 'column' },
  fullPane: { position: 'absolute', inset: 0 },
  compactInspector: { position: { default: 'relative', [frameConditions.workbenchCompact]: 'absolute' }, inset: 0 },
  desktopOnly: { display: { default: 'flex', [frameConditions.workbenchCompact]: 'none' } },
  inspector: { minHeight: 0, minWidth: 0, flex: 1, overflow: 'auto', backgroundColor: colors.surface },
});

export function Workbench({
  header,
  children,
  inspector,
}: {
  readonly header?: ReactNode;
  readonly children: ReactNode;
  readonly inspector?: { readonly label: string; readonly content: ReactNode } | undefined;
}): ReactNode {
  const id = useId();
  const hasInspector = inspector !== undefined;

  return (
    <div {...stylex.props(styles.root)}>
      {header !== undefined && header !== null && <div {...stylex.props(styles.header)}>{header}</div>}
      <div {...stylex.props(styles.body)}>
        <Resizable.Root disabled={!hasInspector} {...stylex.props(styles.split)}>
          <Resizable.Pane
            id={`${id}-main`}
            initialSizePercent={64}
            minimumSizePercent={30}
            {...stylex.props(styles.pane, hasInspector ? styles.desktopOnly : styles.fullPane)}
          >
            {children}
          </Resizable.Pane>
          {inspector !== undefined && (
            <>
              <Resizable.Handle aria-label={`Resize ${inspector.label}`} {...stylex.props(styles.desktopOnly)} />
              <Resizable.Pane
                id={`${id}-inspector`}
                initialSizePercent={36}
                minimumSizePercent={20}
                maximumSizePercent={70}
                {...stylex.props(styles.pane, styles.compactInspector)}
              >
                <aside aria-label={inspector.label} {...stylex.props(styles.inspector)}>
                  {inspector.content}
                </aside>
              </Resizable.Pane>
            </>
          )}
        </Resizable.Root>
      </div>
    </div>
  );
}

export function WorkbenchScroll({
  label,
  children,
  scrollRestorationId,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly scrollRestorationId?: string;
}): ReactNode {
  const scroll = useScrollTabIndex<HTMLDivElement>();

  return (
    <div
      ref={scroll.ref}
      role="region"
      aria-label={label}
      tabIndex={scroll.tabIndex}
      data-scroll-restoration-id={scrollRestorationId}
      {...stylex.props(styles.scroll)}
    >
      {children}
    </div>
  );
}

export function WorkbenchFooter({ children }: { readonly children: ReactNode }): ReactNode {
  return <div {...stylex.props(styles.footer)}>{children}</div>;
}
