import * as stylex from '@stylexjs/stylex';
import { ArrowLeft } from 'lucide-react';
import { Children } from 'react';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Heading, Muted } from '../../core/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, pageGeometry, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { ContentTabs, RouteLink } from '../../navigation/src/index.ts';
import type { ContentTab } from '../../navigation/src/index.ts';
import { frame } from './frame.stylex.ts';
import { PageTitle } from './page-context.tsx';
import { PageInset } from './page-inset.tsx';
import { PageLayout } from './page-layout.tsx';
import { renderPageAction } from './workspace-page.tsx';
import type { PageAction } from './workspace-page.tsx';

const styles = stylex.create({
  body: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: pageGeometry.sectionGap,
    minWidth: 0,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    WebkitFontSmoothing: 'antialiased',
  },
  back: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': spacing.sm,
    'minHeight': controls.coarseTarget,
    'minWidth': 0,
    'maxWidth': '100%',
    'color': colors.ink,
    'textDecorationLine': 'none',
    ':hover': { textDecorationLine: { [conditions.hoverPointer]: 'underline' } },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  backIcon: { flexShrink: 0 },
  backLabel: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    flexBasis: frame.recordContentWidth,
    flexGrow: 1,
    gap: pageGeometry.sectionGap,
    minWidth: 0,
  },
  header: { display: 'grid', gap: spacing.md, minWidth: 0 },
  identity: { display: 'flex', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.xs,
    minWidth: 0,
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  title: { minWidth: 0, outlineStyle: 'none' },
  skeletonLine: { display: 'inline-flex', alignItems: 'center', height: '1lh', maxWidth: '100%', verticalAlign: 'top' },
  skeletonBar: {
    display: 'block',
    width: '100%',
    height: '0.6em',
    backgroundColor: colors.line,
    borderRadius: radii.sm,
  },
  titleSkeleton: { width: '18ch' },
  descriptionSkeleton: { width: '36ch' },
  icon: { display: 'inline-flex', alignItems: 'center', flexShrink: 0 },
  aside: {
    display: 'flex',
    flexDirection: 'column',
    flexBasis: frame.recordAsideWidth,
    flexGrow: 1,
    gap: spacing.xl,
    minWidth: 0,
  },
});

export type RecordPageBodyProps = { readonly children: ReactNode };
export type RecordPageInsetProps = { readonly children: ReactNode };

type RecordBackProps = {
  readonly backLabel: string;
  readonly backHref: string;
  readonly onBack?: () => void;
  readonly actions?: ReactNode;
};

export type RecordPageHeaderProps = {
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  /** Inline metadata row inside `<header>` for `Status`, `Badge`, `CopyValue` ID, or `Timestamp`. */
  readonly meta?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  /** Use the compact operational heading scale instead of the hero page title. */
  readonly isCompact?: boolean | undefined;
  /** Reserve the heading (and optional description) height with skeletons on a cold load for zero CLS. */
  readonly isLoading?: boolean | undefined;
  /** Reserve the description line height while `isLoading` is true even before description text is known. */
  readonly hasDescription?: boolean | undefined;
};

export type RecordPageAsideProps = { readonly children: ReactNode; readonly label?: string };

function RecordBackLink({ backLabel, backHref, onBack }: RecordBackProps): ReactNode {
  return (
    <RouteLink
      href={backHref}
      {...stylex.props(styles.back)}
      onClick={(event) => {
        if (onBack === undefined || event.defaultPrevented || event.button !== 0) {
          return;
        }

        const hasCommandModifier = event.metaKey || event.ctrlKey;
        const hasAlternateModifier = event.shiftKey || event.altKey;

        if (hasCommandModifier || hasAlternateModifier) {
          return;
        }

        event.preventDefault();
        onBack();
      }}
    >
      <ArrowLeft size={16} aria-hidden {...stylex.props(styles.backIcon)} />
      <span {...stylex.props(styles.backLabel)}>{backLabel}</span>
    </RouteLink>
  );
}

function RecordLayout<Item extends string>({
  navigation,
  scrollRestorationId,
  children,
  ...props
}: RecordBackProps & {
  readonly navigation?: ComponentProps<typeof PageLayout<Item>>['navigation'];
  readonly scrollRestorationId?: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <PageLayout
      showBreadcrumb
      actions={props.actions}
      title={<RecordBackLink {...props} />}
      navigation={navigation}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <div data-mechane-page="record">{children}</div>
    </PageLayout>
  );
}

function RecordPageBody({ children }: RecordPageBodyProps): ReactNode {
  return (
    <PageInset>
      <div {...stylex.props(styles.body)}>{children}</div>
    </PageInset>
  );
}

function RecordPageInset({ children }: RecordPageInsetProps): ReactNode {
  return <div {...stylex.props(styles.content)}>{children}</div>;
}

function RecordPageHeader({
  title,
  description,
  meta,
  icon,
  titleRef,
  isCompact = false,
  isLoading = false,
  hasDescription = false,
}: RecordPageHeaderProps): ReactNode {
  const hasMeta = Children.toArray(meta).length > 0;

  const shouldShowDescription = isLoading
    ? hasDescription || (description !== undefined && description !== null)
    : description !== undefined && description !== null;

  return (
    <header {...stylex.props(styles.header)}>
      <div {...stylex.props(styles.identity)}>
        {icon !== undefined && icon !== null && (
          <span aria-hidden {...stylex.props(styles.icon)}>
            {icon}
          </span>
        )}
        {isLoading ? (
          <Heading isCompact={isCompact} aria-hidden {...stylex.props(styles.title)}>
            <span {...stylex.props(styles.skeletonLine, styles.titleSkeleton)}>
              <span {...stylex.props(styles.skeletonBar)} />
            </span>
          </Heading>
        ) : (
          <PageTitle
            render={<Heading isCompact={isCompact} />}
            ref={titleRef}
            tabIndex={-1}
            {...stylex.props(styles.title)}
          >
            {title}
          </PageTitle>
        )}
      </div>
      {hasMeta && <div {...stylex.props(styles.meta)}>{meta}</div>}
      {shouldShowDescription && (
        <Muted aria-hidden={isLoading ? true : undefined}>
          {isLoading ? (
            <span {...stylex.props(styles.skeletonLine, styles.descriptionSkeleton)}>
              <span {...stylex.props(styles.skeletonBar)} />
            </span>
          ) : (
            description
          )}
        </Muted>
      )}
    </header>
  );
}

function RecordPageAside({ children, label = 'Properties' }: RecordPageAsideProps): ReactNode {
  return (
    <aside aria-label={label} {...stylex.props(styles.aside)}>
      {children}
    </aside>
  );
}

export type RecordPageViewBody =
  | { readonly kind: 'single'; readonly content: ReactNode }
  | {
      readonly kind: 'tabs';
      readonly label: string;
      readonly items: readonly [ContentTab, ContentTab, ...ReadonlyArray<ContentTab>];
      readonly defaultSelectedId?: string | undefined;
    };

export type RecordPageViewProps = Omit<RecordBackProps, 'actions'> &
  RecordPageHeaderProps & {
    readonly action?: PageAction | undefined;
    readonly metrics?: ReactNode;
    readonly body: RecordPageViewBody;
    readonly scrollRestorationId?: string | undefined;
  };

/** Flat single-component record view with built-in inset, optional summary metrics, and single body or `>= 2` tabs. */
function RecordPageView({
  backLabel,
  backHref,
  onBack,
  action,
  scrollRestorationId,
  metrics,
  body,
  ...header
}: RecordPageViewProps): ReactNode {
  return (
    <RecordLayout
      backLabel={backLabel}
      backHref={backHref}
      {...(onBack !== undefined && { onBack })}
      actions={renderPageAction(action)}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <RecordPageBody>
        <RecordPageInset>
          <RecordPageHeader {...header} />
          {metrics !== undefined && metrics !== null && <div data-mechane-block="summary">{metrics}</div>}
          <div data-mechane-block="surface">
            {body.kind === 'single' ? (
              body.content
            ) : (
              <ContentTabs
                label={body.label}
                items={body.items}
                {...(body.defaultSelectedId !== undefined && { defaultSelectedId: body.defaultSelectedId })}
              />
            )}
          </div>
        </RecordPageInset>
      </RecordPageBody>
    </RecordLayout>
  );
}

export const RecordPage = {
  Layout: RecordLayout,
  Body: RecordPageBody,
  Content: RecordPageInset,
  Header: RecordPageHeader,
  Aside: RecordPageAside,
  View: RecordPageView,
};
