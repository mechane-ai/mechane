import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Muted, Stack } from '../../core/src/index.ts';
import { MessageReactions } from './message-reactions.tsx';
import type { MessageReaction, ReactionChoice, ReactionToggleDetails } from './message-reactions.tsx';
import { Message } from './message.tsx';

const LOCALE = 'en-US';
const LARGE_COUNT = 1204;

const choices: ReadonlyArray<ReactionChoice> = [
  { emoji: '👍', name: 'Thumbs up' },
  { emoji: '🎉', name: 'Party popper' },
  { emoji: '👀', name: 'Eyes' },
  { emoji: '❤️', name: 'Red heart' },
  { emoji: '🚀', name: 'Rocket' },
];

const reactions: ReadonlyArray<MessageReaction> = [
  { emoji: '👍', name: 'Thumbs up', count: 3, isReacted: true },
  { emoji: '🎉', name: 'Party popper', count: 1, isReacted: false },
  { emoji: '👀', name: 'Eyes', count: 2, isReacted: false },
];

type ReactionsBoardProps = {
  readonly initial: ReadonlyArray<MessageReaction>;
  readonly isDisabled?: boolean;
  readonly offered?: ReadonlyArray<ReactionChoice>;
};

function applyToggle({
  current,
  details,
}: {
  readonly current: ReadonlyArray<MessageReaction>;
  readonly details: ReactionToggleDetails;
}): ReadonlyArray<MessageReaction> {
  const delta = details.isReacted ? 1 : -1;
  const existing = current.find((reaction) => reaction.emoji === details.emoji);

  if (existing === undefined) {
    const name = choices.find((choice) => choice.emoji === details.emoji)?.name ?? details.emoji;

    return [...current, { emoji: details.emoji, name, count: 1, isReacted: true }];
  }

  return current
    .map((reaction) =>
      reaction.emoji === details.emoji
        ? { ...reaction, count: reaction.count + delta, isReacted: details.isReacted }
        : reaction,
    )
    .filter((reaction) => reaction.count > 0);
}

function ReactionsBoard({ initial, isDisabled = false, offered = choices }: ReactionsBoardProps): ReactNode {
  const [current, setCurrent] = useState(initial);
  const [request, setRequest] = useState('No reaction requested');

  function toggle(details: ReactionToggleDetails): void {
    setRequest(`${details.isReacted ? 'Add' : 'Remove'} requested: ${details.emoji}`);
    setCurrent((previous) => applyToggle({ current: previous, details }));
  }

  return (
    <Stack isCompact>
      <Message
        author="Ada Example"
        meta="Nov 4, 5:24 PM"
        reactions={
          <MessageReactions
            reactions={current}
            choices={offered}
            locale={LOCALE}
            isDisabled={isDisabled}
            onReactionToggle={toggle}
          />
        }
      >
        The synthetic evaluation finished. The summary is ready for review.
      </Message>
      <Muted role="status">{request}</Muted>
    </Stack>
  );
}

const meta = {
  title: 'AI/MessageReactions',
  component: MessageReactions,
  parameters: {
    docs: {
      description: {
        component:
          'Supported. MessageReactions is a row of reaction chips and an add control, for the reactions slot of Message. Each chip shows an emoji, a formatted count and whether the viewer reacted, and toggles through onReactionToggle. Its accessible name comes from the emoji name and count, such as "Thumbs up, 3", and the button reports its pressed state. The add control opens a menu of the emoji the application supplies as choices, with the viewer\'s own marked; Elements ships no emoji list or picker. Both report the same request: the emoji and whether the viewer asks to react or withdraw. Nothing changes until the application supplies new reactions, so it owns counts, who reacted, permission (isDisabled keeps counts visible) and failed writes. Unlike Message actions, which appear on hover, reactions stay visible. Use a Message action for a command that is not a reaction.',
      },
    },
  },
} satisfies Meta<typeof MessageReactions>;

export default meta;
type Story = StoryObj;

export const OnAMessage: Story = { render: () => <ReactionsBoard initial={reactions} /> };

export const NoReactionsYet: Story = { render: () => <ReactionsBoard initial={[]} /> };

export const ReadOnly: Story = { render: () => <ReactionsBoard initial={reactions} isDisabled /> };

export const NoChoicesToAdd: Story = { render: () => <ReactionsBoard initial={reactions} offered={[]} /> };

export const LargeCount: Story = {
  render: () => (
    <ReactionsBoard initial={[{ emoji: '🚀', name: 'Rocket', count: LARGE_COUNT, isReacted: true }, ...reactions]} />
  ),
};

export const ChatVariant: Story = {
  render: () => (
    <Message
      author="Coordinator"
      variant="chat"
      reactions={
        <MessageReactions reactions={reactions} choices={choices} locale={LOCALE} onReactionToggle={() => undefined} />
      }
    >
      I started the synthetic comparison and will post the result here.
    </Message>
  ),
};

export const ManyReactionsAtNarrowWidth: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => (
    <ReactionsBoard
      initial={choices.map((choice, index) => ({ ...choice, count: index + 1, isReacted: index % 2 === 0 }))}
    />
  ),
};
