import { Conversation, Message } from '@mechane-ai/elements/ai';
import { UnsafeSkeletonText } from '@mechane-ai/elements/unsafe';
import type { ReactNode } from 'react';

const placeholderReason = 'Reserves conversation message geometry while session events load';

export function ConversationPlaceholder(): ReactNode {
  return (
    <Conversation.Root shouldFollow={false}>
      <Conversation.Viewport label="Conversation">
        <Conversation.Content>
          <Message author="" kind="user" avatar={<UnsafeSkeletonText reason={placeholderReason} width="8ch" />}>
            <UnsafeSkeletonText reason={placeholderReason} lines={2} width="70%" />
          </Message>
          <Message author="" avatar={<UnsafeSkeletonText reason={placeholderReason} width="12ch" />}>
            <UnsafeSkeletonText reason={placeholderReason} lines={4} />
          </Message>
        </Conversation.Content>
      </Conversation.Viewport>
    </Conversation.Root>
  );
}
