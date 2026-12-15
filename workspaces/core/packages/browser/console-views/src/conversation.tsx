import { conversationSurface } from '@mechane-ai/elements/ai';
import { paneLayoutSurface } from '@mechane-ai/elements/layout';

export function pendingConversationSurface() {
  return paneLayoutSurface({
    label: 'Session activity',
    mode: 'split',
    layout: { kind: 'pane', id: 'transcript', title: 'Session conversation' },
    panes: { transcript: conversationSurface({ data: [] }) },
  });
}
