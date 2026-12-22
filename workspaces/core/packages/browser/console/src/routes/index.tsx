import { createFileRoute } from '@tanstack/react-router';
import { tableSearch } from '../managed-navigation.ts';
import type { ConsoleLocation } from '../types.ts';

const CONNECTIONS_VIEW = 'connections';
const SETTINGS_VIEW = 'definition';
const FILES_VIEW = 'files';
const DEPLOYMENTS_VIEW = 'deployments';

function viewSearch(value: unknown): Pick<ConsoleLocation, 'view'> {
  switch (value) {
    case CONNECTIONS_VIEW:
    case SETTINGS_VIEW:
    case FILES_VIEW:
    case DEPLOYMENTS_VIEW:
      return { view: value };

    default:
      return {};
  }
}

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): ConsoleLocation => ({
    ...tableSearch(search),
    ...(search['authorization'] === 'failed' || search['authorization'] === 'success'
      ? { authorization: search['authorization'] }
      : {}),
    ...(typeof search['provider'] === 'string' ? { provider: search['provider'] } : {}),
    ...(typeof search['exoPair'] === 'string' ? { exoPair: search['exoPair'] } : {}),
    ...(typeof search['exoInstall'] === 'string' ? { exoInstall: search['exoInstall'] } : {}),
    ...(typeof search['shareRequest'] === 'string' && search['shareRequest'].length > 0
      ? { shareRequest: search['shareRequest'] }
      : {}),
    ...(typeof search['workspace'] === 'string' ? { workspace: search['workspace'] } : {}),
    ...(typeof search['page'] === 'string' ? { page: search['page'] } : {}),
    ...viewSearch(search['view']),
  }),
});
