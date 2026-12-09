import * as stylex from '@stylexjs/stylex';
import { useId, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { SectionHeading } from '../../core/src/section-heading.tsx';
import type { SectionHeadingProps } from '../../core/src/section-heading.tsx';
import { layers } from '../../foundations/src/constants.stylex.ts';
import { TabBarActionsContext } from '../../foundations/src/tab-bar-actions-context.tsx';
import { pageGeometry } from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { PageNavigation, PageNavigationPlaceholder, PageTabBar } from '../../navigation/src/index.ts';
import type {
  PageNavigationPlaceholderProps,
  PageNavigationProps,
  PageTabBarProps,
} from '../../navigation/src/index.ts';
import { ReadingSection } from './page-context.tsx';
import { PageInset } from './page-inset.tsx';
import { PageToolbar } from './page-toolbar.tsx';
import type { PageToolbarProps } from './page-toolbar.tsx';

type Navigation<Item extends string> =
  | PageNavigationProps<Item>
  | (PageNavigationPlaceholderProps & { readonly isPlaceholder: true });

export type PageLayoutTabs<Item extends string = string> = Omit<PageTabBarProps<Item>, 'actionsSlotRef'>;

type PageLayoutProps<Item extends string = string> = PageToolbarProps & {
  readonly ref?: Ref<HTMLDivElement>;
  readonly navigation?: Navigation<Item> | undefined;
  readonly tabs?: PageLayoutTabs<Item> | undefined;
  readonly hasTabActionsSlot?: boolean | undefined;
  readonly children: ReactNode;
  readonly scrollRestorationId?: string;
};

const styles = stylex.create({
  page: {
    height: '100dvh',
    maxHeight: '100%',
    minWidth: 0,
    minHeight: 0,
    display: 'grid',
    gridTemplateRows: 'auto minmax(0, 1fr)',
  },
  header: { minWidth: 0 },
  body: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    minHeight: 0,
    overflow: 'auto',
    containerType: 'size',
    containerName: 'page-body',
    scrollPaddingBlockStart: pageGeometry.toolbarHeight,
  },
  section: { minWidth: 0, flexShrink: 0, isolation: 'isolate' },
  sectionContent: { isolation: 'isolate' },
  sectionHeader: {
    position: { 'default': 'static', '@container page-body (min-height: 260px)': 'sticky' },
    insetBlockStart: 0,
    zIndex: layers.sticky,
  },
});

export function PageLayout<Item extends string = string>({
  ref,
  navigation,
  tabs,
  hasTabActionsSlot = false,
  children,
  scrollRestorationId = 'page-body',
  ...toolbar
}: PageLayoutProps<Item>): ReactNode {
  const scroll = useScrollTabIndex<HTMLDivElement>();
  const [tabActionsHost, setTabActionsHost] = useState<HTMLElement | null>(null);

  const hasInteractiveNavigation = navigation !== undefined && !('isPlaceholder' in navigation);
  const shouldProvideTabActions = hasTabActionsSlot && (tabs !== undefined || hasInteractiveNavigation);

  return (
    <div ref={ref} {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.header)}>
        <PageToolbar {...toolbar} />
        {navigation !== undefined &&
          ('isPlaceholder' in navigation ? (
            <PageNavigationPlaceholder {...navigation} />
          ) : (
            <PageNavigation {...navigation} {...(shouldProvideTabActions && { actionsSlotRef: setTabActionsHost })} />
          ))}
        {tabs !== undefined && (
          <PageTabBar {...tabs} {...(shouldProvideTabActions && { actionsSlotRef: setTabActionsHost })} />
        )}
      </div>
      <TabBarActionsContext value={shouldProvideTabActions ? tabActionsHost : null}>
        <div
          ref={scroll.ref}
          tabIndex={scroll.tabIndex}
          data-page-viewport=""
          data-scroll-restoration-id={scrollRestorationId}
          {...stylex.props(styles.body)}
        >
          {children}
        </div>
      </TabBarActionsContext>
    </div>
  );
}

type PageSectionProps = SectionHeadingProps &
  (
    | { readonly children: ReactNode; readonly summary?: ReactNode }
    | { readonly summary: ReactNode; readonly children?: ReactNode }
  );

/** The heading and children span the pane. Only a supplied summary receives a content inset. */
export function PageSection({ children, summary, ...heading }: PageSectionProps): ReactNode {
  const hasSummary = summary !== null && summary !== undefined && typeof summary !== 'boolean';
  const generatedId = useId();
  const id = heading.id ?? generatedId;

  return (
    <ReadingSection aria-labelledby={id} {...stylex.props(styles.section)}>
      <div {...stylex.props(styles.sectionHeader)}>
        <SectionHeading {...heading} id={id} />
      </div>
      <div {...stylex.props(styles.sectionContent)}>
        {hasSummary && <PageInset>{summary}</PageInset>}
        {children}
      </div>
    </ReadingSection>
  );
}
