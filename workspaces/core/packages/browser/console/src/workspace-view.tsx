import type { ConsoleData, ViewerSession } from '@mechane/console-data';
import { MembershipRole } from '@mechane/protocol';
import type { ReactNode } from 'react';
import { ExoImportConsent } from './screens/exo-import-consent.tsx';
import { ExoPairingConsent } from './screens/exo-pairing-consent.tsx';
import { WorkspaceDeployments } from './screens/managed-deployments.tsx';
import { ManagedScreen } from './screens/managed.tsx';
import { PersonalConnections } from './screens/personal-connections.tsx';
import { SharingConsent } from './screens/sharing-consent.tsx';
import { WorkspaceFiles } from './screens/workspace-files.tsx';
import { WorkspaceSettings } from './screens/workspace-settings.tsx';
import type { ConsoleNavigation } from './types.ts';

type ViewProps = ConsoleNavigation & { readonly data: ConsoleData; readonly session: ViewerSession };

export function WorkspaceView({ data, session, location, navigate }: ViewProps): ReactNode {
  if (location.exoPair !== undefined) {
    return <ExoPairingConsent key={location.exoPair} data={data} requestId={location.exoPair} />;
  }

  if (location.exoInstall !== undefined) {
    return <ExoImportConsent key={location.exoInstall} data={data} requestId={location.exoInstall} />;
  }

  if (location.shareRequest !== undefined) {
    return (
      <SharingConsent
        key={location.shareRequest}
        data={data}
        requestId={location.shareRequest}
        onCancel={() => navigate({ workspace: data.workspace.id })}
      />
    );
  }

  if (location.view === 'connections' && data.workspace.role === MembershipRole.Owner) {
    return <PersonalConnections data={data} location={location} />;
  }

  return location.view === 'definition' || location.view === 'connections' ? (
    <WorkspaceSettings data={data} session={session} workspace={data.workspace} />
  ) : location.view === 'files' ? (
    <WorkspaceFiles data={data} location={location} />
  ) : location.agent === undefined && location.view === 'deployments' ? (
    <WorkspaceDeployments data={data} location={location} />
  ) : (
    <ManagedScreen
      key={JSON.stringify([location.agent, location.session, location.thread])}
      data={data}
      location={location}
      navigate={navigate}
    />
  );
}
