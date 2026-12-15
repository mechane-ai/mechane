import { SandboxWebAccess } from '@mechane/deployment';
import { managedModelSettings } from '@mechane/model-gateway';
import { EXO_IMPORT_PROGRAM_URL, RequestConflict, ServiceUnavailable } from '@mechane/protocol';
import { MediaType } from '@mechane/records';
import { resolveManagedToolsets } from '@mechane/runtime';
import { DEFAULT_WORKER_SETTING } from '@mechane/sandbox-wire';
import { posix } from 'node:path';
import type { ManagedRequest } from '../managed/types.ts';
import { removeBucketObject, storeManagedFile } from '../managed/upload.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'workspaceFiles'>;
type SessionStore = Services['store']['managed']['exoImportSessions'];
type ImportTarget = Parameters<SessionStore['find']>[0];
type ImportInput = Omit<ImportTarget, 'mountPath'> & { readonly env: Services; readonly collector: Uint8Array | null };
type ImportSession = Pick<Awaited<ReturnType<SessionStore['ensure']>>, 'managedAgentId' | 'sessionId' | 'grantId'>;

const SOURCE_LABEL_LENGTH = 8;
const program: Readonly<URL> = new URL(EXO_IMPORT_PROGRAM_URL);
const filename = posix.basename(program.pathname);
const mountPath = posix.join('/workspace', filename);

const bashOnly = [
  {
    type: 'agent_toolset_20260401',
    default_config: { enabled: false },
    configs: [{ type: 'bash', name: 'bash', ...DEFAULT_WORKER_SETTING }],
  },
] as const;

function installation(configuration: Services['configuration'], title: string) {
  const offers = configuration.model.offers;
  const [model] = offers;

  if (model === undefined) {
    throw new ServiceUnavailable({ reason: 'Managed agents require a configured model' });
  }

  const tools = resolveManagedToolsets(bashOnly, configuration.managedWeb);
  const networking = { web_access: SandboxWebAccess.Packages, additional_hosts: [program.hostname] };
  const config = { type: 'self_hosted', runtime: { mode: 'installed', networking } };

  return {
    title,
    agent: {
      definition: { name: title, model: model.id, tools },
      normalizeModel: (value: unknown) => managedModelSettings({ offers, value }),
    },
    environment: { installationDefaults: configuration.sandbox, body: { name: title, config } },
  };
}

export async function ensureImportSession({
  env: services,
  collector,
  ...identity
}: ImportInput): Promise<ImportSession> {
  const { store, configuration, workspaceFiles } = services;
  const imports = store.managed.exoImportSessions;
  const target = { ...identity, mountPath };
  const existing = await imports.find(target);

  if (existing !== null) {
    return existing;
  }

  if (collector === null || target.renewSessionId !== null) {
    throw new RequestConflict({ reason: 'The original import session is unavailable' });
  }

  const title = `exo Gmail ${target.sourceId.slice(0, SOURCE_LABEL_LENGTH)}`;
  const settings = installation(configuration, title);
  const scope = { workspaceId: target.workspaceId, principalId: target.principalId, isAdmin: true };
  const uploaded = { filename, mimeType: MediaType.OctetStream, bytes: collector, expiresAt: null };

  return await storeManagedFile({
    files: store.managed.files,
    scope,
    workspaceFiles,
    uploaded,
    persist: async (file) => {
      const session = await imports.ensure({ ...settings, target, file });

      // A racing review can commit the same session while its peer uploads the collector.
      if (session.fileId !== file.id) {
        await removeBucketObject(workspaceFiles, file.r2Key);
      }

      return session;
    },
  });
}
