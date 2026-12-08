import { createFileRoute } from '@tanstack/react-router';
import { sessionSearch } from '../managed-navigation.ts';

export const Route = createFileRoute('/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId')({
  validateSearch: sessionSearch,
  head: () => ({ meta: [{ title: 'Session · Mechane Console' }] }),
});
