import * as stylex from '@stylexjs/stylex';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/react/primitive';
import { File } from 'lucide-react';
import type { ReactNode } from 'react';
import { ContentLink } from '../../content/src/link.ts';
import { Markdown } from '../../content/src/markdown/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

const styles = stylex.create({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.sm,
    minWidth: 0,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.regularWeight,
  },
  header: { display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap', minWidth: 0 },
  avatar: { display: 'inline-flex', flexShrink: 0 },
  author: { fontWeight: typography.mediumWeight, minWidth: 0, overflowWrap: 'anywhere' },
  speaker: {
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
    paddingBlock: spacing.xxs,
    paddingInline: spacing.sm,
    borderRadius: radii.md,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    fontWeight: typography.mediumWeight,
    whiteSpace: 'nowrap',
  },
  speakerNeutral: { color: colors.muted, backgroundColor: colors.canvas },
  speakerAccent: { color: colors.focus, backgroundColor: `color-mix(in srgb, ${colors.focus} 14%, ${colors.surface})` },
  speakerPositive: { color: colors.accent, backgroundColor: colors.accentSoft },
  speakerWarning: { color: colors.warning, backgroundColor: colors.warningSoft },
  speakerNegative: { color: colors.danger, backgroundColor: colors.dangerSoft },
  meta: {
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    fontVariantNumeric: 'tabular-nums',
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  quote: {
    margin: 0,
    paddingInlineStart: spacing.sm,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: colors.line,
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
    maxWidth: '100%',
  },
  content: { minWidth: 0, overflowWrap: 'anywhere', lineHeight: typography.proseLineHeight },
  user: { paddingBlock: spacing.md, paddingInline: spacing.lg, borderRadius: radii.sm, backgroundColor: colors.canvas },
  bubble: { width: 'fit-content', maxWidth: '85%', marginInlineStart: 'auto', borderRadius: radii.md },
  chatReply: { minHeight: { default: controls.height, [conditions.coarsePointer]: controls.coarseTarget } },
  assistant: {},
  system: { color: colors.muted, paddingBlock: spacing.sm },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  messageActions: {
    gap: spacing.xs,
    opacity: {
      default: 1,
      [conditions.hoverPointer]: {
        default: 0,
        [stylex.when.ancestor(':hover')]: 1,
        [stylex.when.ancestor(':focus-within')]: 1,
      },
    },
  },
  reservedActions: { minHeight: { default: controls.height, [conditions.coarsePointer]: controls.coarseTarget } },
  attachments: { display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: spacing.sm, minWidth: 0 },
  attachment: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    minWidth: 0,
    maxWidth: '100%',
    padding: spacing.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.regularWeight,
  },
  attachmentText: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.xxs,
    flex: '1 1 12ch',
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  icon: { color: colors.muted, flexShrink: 0 },
});

export type MessageKind = 'user' | 'assistant' | 'system';

/** Semantic tone for the optional inline `speaker` pill badge on a `Message`. */
export type MessageSpeakerTone = 'neutral' | 'accent' | 'positive' | 'warning' | 'negative';

export type MessageProps = {
  readonly author: string;
  readonly children: ReactNode;
  readonly id?: string;
  readonly kind?: MessageKind;
  readonly meta?: ReactNode;
  readonly avatar?: ReactNode;
  readonly actions?: ReactNode;
  readonly attachments?: ReactNode;
  /** A `MessageReactions` row. It stays visible, unlike `actions`, which appear on hover where a pointer hovers. */
  readonly reactions?: ReactNode;
  readonly variant?: 'default' | 'chat';
  /** Optional compact inline pill badge naming the speaker role in a multi-agent thread, e.g. `"Coordinator"`. */
  readonly speaker?: string | undefined;
  /** Semantic tone for the `speaker` pill badge. Defaults to `'neutral'`. */
  readonly speakerTone?: MessageSpeakerTone | undefined;
  /** Optional compact single-line quoted handoff context rendered with a subtle left rule above the message body. */
  readonly quote?: string | undefined;
};

export type MessageAttachmentProps = {
  readonly name: string;
  readonly description?: string;
  readonly href?: string;
  readonly actions?: ReactNode;
};

const kinds = { user: styles.user, assistant: styles.assistant, system: styles.system } satisfies Record<
  MessageKind,
  stylex.StyleXStyles
>;

const speakerTones = {
  neutral: styles.speakerNeutral,
  accent: styles.speakerAccent,
  positive: styles.speakerPositive,
  warning: styles.speakerWarning,
  negative: styles.speakerNegative,
} satisfies Record<MessageSpeakerTone, stylex.StyleXStyles>;

const chatKinds = { user: styles.bubble, assistant: styles.chatReply, system: null };

function messageState({ kind }: { kind: MessageKind }) {
  return { kind };
}

/** A message an agent reads: named by its author, with who it is from and the text it shows. */
const message = definePrimitive({
  name: 'message',
  options: { kind: 'string' },
  state: messageState,
  sync: messageState,
  controlled: ['kind'],
  api: () => ({}),
  agent: { actions: [] },
  slots: (slot) => ({ root: slot({}), description: slot({}) }),
});

const { Root: MessageRoot, Description: MessageText } = createParts(message, { root: 'article', description: 'div' });

export function Message({
  author,
  children,
  id,
  kind = 'assistant',
  meta,
  avatar,
  actions,
  attachments,
  reactions,
  variant = 'default',
  speaker,
  speakerTone = 'neutral',
  quote,
}: MessageProps): ReactNode {
  const isChat = variant === 'chat';
  const hasSpeaker = speaker !== undefined && speaker.length > 0;
  const hasQuote = quote !== undefined && quote.length > 0;
  const hasHeaderExtras = avatar !== undefined || meta !== undefined || hasSpeaker;
  const hasHeader = !isChat || hasHeaderExtras;
  const showAuthor = author.length > 0 && (!hasSpeaker || author !== speaker);
  const accessibleAuthor = author.length > 0 ? author : (speaker ?? '');
  const shouldReserveActions = isChat && kind === 'assistant';

  const header = hasHeader ? (
    <header {...stylex.props(styles.header)}>
      {avatar !== undefined && <span {...stylex.props(styles.avatar)}>{avatar}</span>}
      {showAuthor && <span {...stylex.props(styles.author)}>{author}</span>}
      {hasSpeaker && <span {...stylex.props(styles.speaker, speakerTones[speakerTone])}>{speaker}</span>}
      {meta !== undefined && <div {...stylex.props(styles.meta)}>{meta}</div>}
    </header>
  ) : null;

  return (
    <MessageRoot
      kind={kind}
      {...(id !== undefined && { id })}
      aria-label={accessibleAuthor}
      {...stylex.props(styles.root, kinds[kind], isChat && chatKinds[kind], stylex.defaultMarker())}
    >
      {header}
      {hasQuote && (
        <p title={quote} {...stylex.props(styles.quote)}>
          {quote}
        </p>
      )}
      <MessageText {...stylex.props(styles.content)}>
        {isChat && kind === 'assistant' && typeof children === 'string' ? <Markdown>{children}</Markdown> : children}
      </MessageText>
      {attachments !== undefined && <div {...stylex.props(styles.attachments)}>{attachments}</div>}
      {reactions}
      {(actions !== undefined || shouldReserveActions) && (
        <footer
          {...stylex.props(styles.actions, styles.messageActions, shouldReserveActions && styles.reservedActions)}
        >
          {actions}
        </footer>
      )}
    </MessageRoot>
  );
}

export function MessageAttachment({ name, description, href, actions }: MessageAttachmentProps): ReactNode {
  return (
    <div {...stylex.props(styles.attachment)}>
      <File size={16} aria-hidden {...stylex.props(styles.icon)} />
      <div {...stylex.props(styles.attachmentText)}>
        {href === undefined ? <span>{name}</span> : <ContentLink href={href}>{name}</ContentLink>}
        {description !== undefined && <span {...stylex.props(styles.meta)}>{description}</span>}
      </div>
      {actions !== undefined && <div {...stylex.props(styles.actions)}>{actions}</div>}
    </div>
  );
}
