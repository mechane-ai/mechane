import * as stylex from '@stylexjs/stylex';
import { Toggle } from '@ui-sdk/react/toggle';
import { SmilePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '../../core/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { Menu } from '../../overlays/src/index.ts';

const styles = stylex.create({
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, minWidth: 0 },
  chip: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': controls.compactGap,
    'boxSizing': 'border-box',
    'minHeight': { default: controls.compactHeight, [conditions.coarsePointer]: controls.coarseTarget },
    'paddingBlock': 0,
    'paddingInline': spacing.sm,
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderColor': colors.line,
    'borderRadius': radii.sm,
    'backgroundColor': colors.surface,
    'color': colors.muted,
    'fontFamily': typography.fontFamily,
    'WebkitFontSmoothing': 'antialiased',
    'fontSize': typography.captionSize,
    'lineHeight': typography.captionLineHeight,
    'fontWeight': typography.regularWeight,
    'fontVariantNumeric': 'tabular-nums',
    'whiteSpace': 'nowrap',
    'cursor': 'pointer',
    ':hover:not(:active, [data-disabled])': { backgroundColor: { [conditions.hoverPointer]: colors.canvas } },
    ':active:not([data-disabled])': { backgroundColor: colors.line },
    ':is([data-pressed])': {
      borderColor: colors.focus,
      backgroundColor: `color-mix(in srgb, ${colors.focus} 14%, ${colors.surface})`,
      color: colors.ink,
      fontWeight: typography.mediumWeight,
    },
    ':is([data-disabled])': { opacity: controls.disabledOpacity, cursor: 'default' },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  emoji: { fontSize: typography.bodySize, lineHeight: 1 },
  choice: { display: 'inline-flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
});

/** A reaction that has at least one person behind it. */
export type MessageReaction = {
  readonly emoji: string;
  /** The emoji in words, such as "thumbs up". Screen readers announce it instead of the glyph. */
  readonly name: string;
  readonly count: number;
  /** Whether the viewer is one of the people who reacted. */
  readonly isReacted: boolean;
};

/** One emoji the viewer may add, from the list the application supplies. */
export type ReactionChoice = { readonly emoji: string; readonly name: string };

/** The request to react or to withdraw a reaction. The application records it and supplies new counts. */
export type ReactionToggleDetails = {
  readonly emoji: string;
  /** Whether the viewer asks to be among the people who reacted. */
  readonly isReacted: boolean;
};

export type ReactionNameDetails = { readonly name: string; readonly count: string };

export type MessageReactionsLabels = {
  /** Names the row of reactions. */
  readonly reactions: string;
  /** Names the control that opens the list of emoji to add. */
  readonly addReaction: string;
  /** Names a reaction's button from its emoji name and formatted count. Its pressed state is announced separately. */
  readonly reactionName: (details: ReactionNameDetails) => string;
};

const defaultLabels: MessageReactionsLabels = {
  reactions: 'Reactions',
  addReaction: 'Add reaction',
  reactionName: ({ name, count }) => `${name}, ${count}`,
};

export type MessageReactionsProps = {
  /** The reactions that exist, in display order. */
  readonly reactions: ReadonlyArray<MessageReaction>;
  /** The emoji the add control offers. The application supplies the list; Elements ships none. */
  readonly choices: ReadonlyArray<ReactionChoice>;
  /** Formats each count. */
  readonly locale: string;
  readonly onReactionToggle: (details: ReactionToggleDetails) => void;
  /** Stops reacting, such as for a viewer without permission. Counts stay visible. */
  readonly isDisabled?: boolean;
  readonly labels?: Partial<MessageReactionsLabels> | undefined;
};

type ChipProps = {
  readonly reaction: MessageReaction;
  readonly count: string;
  readonly isDisabled: boolean;
  readonly labels: MessageReactionsLabels;
  readonly onReactionToggle: (details: ReactionToggleDetails) => void;
};

function ReactionChip({ reaction, count, isDisabled, labels, onReactionToggle }: ChipProps): ReactNode {
  return (
    <Toggle
      pressed={reaction.isReacted}
      disabled={isDisabled}
      aria-label={labels.reactionName({ name: reaction.name, count })}
      onPressedChange={(isReacted) => onReactionToggle({ emoji: reaction.emoji, isReacted })}
      {...stylex.props(styles.chip)}
    >
      <span aria-hidden {...stylex.props(styles.emoji)}>
        {reaction.emoji}
      </span>
      <span aria-hidden>{count}</span>
    </Toggle>
  );
}

type PickerProps = Pick<MessageReactionsProps, 'reactions' | 'choices' | 'isDisabled' | 'onReactionToggle'> & {
  readonly labels: MessageReactionsLabels;
};

function ReactionPicker({ reactions, choices, isDisabled = false, labels, onReactionToggle }: PickerProps): ReactNode {
  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <IconButton variant="ghost" density="compact" disabled={isDisabled} aria-label={labels.addReaction}>
            <SmilePlus size={14} />
          </IconButton>
        }
      />
      <Menu.Popup align="start">
        {choices.map((choice) => (
          <Menu.CheckboxItem
            key={choice.emoji}
            value={choice.emoji}
            closeOnSelect
            checked={reactions.some((reaction) => reaction.emoji === choice.emoji && reaction.isReacted)}
            onCheckedChange={(isReacted) => onReactionToggle({ emoji: choice.emoji, isReacted })}
          >
            <span {...stylex.props(styles.choice)}>
              <span aria-hidden>{choice.emoji}</span>
              <span>{choice.name}</span>
            </span>
          </Menu.CheckboxItem>
        ))}
      </Menu.Popup>
    </Menu.Root>
  );
}

/**
 * Reaction chips and an add control, for the `reactions` slot of `Message`. Each chip toggles and the add control picks
 * from the supplied emoji, and both report `onReactionToggle`. Nothing changes until the application supplies new
 * `reactions`.
 */
export function MessageReactions({
  reactions,
  choices,
  locale,
  onReactionToggle,
  isDisabled = false,
  labels,
}: MessageReactionsProps): ReactNode {
  const words = { ...defaultLabels, ...labels };
  const format = new Intl.NumberFormat(locale);
  const hasChoices = choices.length > 0;

  return (
    <div role="group" aria-label={words.reactions} {...stylex.props(styles.row)}>
      {reactions.map((reaction) => (
        <ReactionChip
          key={reaction.emoji}
          reaction={reaction}
          count={format.format(reaction.count)}
          isDisabled={isDisabled}
          labels={words}
          onReactionToggle={onReactionToggle}
        />
      ))}
      {hasChoices && (
        <ReactionPicker
          reactions={reactions}
          choices={choices}
          isDisabled={isDisabled}
          labels={words}
          onReactionToggle={onReactionToggle}
        />
      )}
    </div>
  );
}
