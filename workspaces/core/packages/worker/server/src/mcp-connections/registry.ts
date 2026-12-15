import type { ControlStore } from '@mechane/control-store';
import { KeyMissing, RequestInvalid } from '@mechane/protocol';
import type { AuthCaller, RuntimeConfiguration } from '@mechane/runtime';
import { Result, Schema } from 'effect';
import { oauthBinding } from './oauth.ts';
import type { InstalledOAuthProvider } from './oauth.ts';

export const CALLBACK_PATH = '/api/mcp-connections/callback';
export type Registry = {
  readonly providers: ReadonlyArray<InstalledOAuthProvider>;
  readonly origin: string;
  readonly settings: RuntimeConfiguration['managedMcp'];
  readonly records: ControlStore['managed']['mcpConnections'];
};
export type Owner = {
  readonly scope: { readonly workspaceId: string; readonly principalId: string };
  readonly sessionId: string;
};
export type Selection = Registry & Owner & { readonly serverId: string };
export type Consent = Selection & {
  readonly installation: InstalledOAuthProvider;
  readonly binding: string;
  readonly allowedTools: ReadonlyArray<string>;
};

const Binding = Schema.Struct({
  fingerprint: Schema.String,
  connectionId: Schema.String.check(Schema.isUUID()),
  allowedTools: Schema.NonEmptyArray(Schema.NonEmptyString),
});
const decodeBinding = Schema.decodeUnknownResult(Schema.fromJsonString(Binding));

export function browserOwner(caller: AuthCaller, workspaceId: string): Owner {
  if (caller.authKind !== 'session') throw new KeyMissing({});

  return { scope: { principalId: caller.principalId, workspaceId }, sessionId: caller.sessionId };
}

function installed(registry: Registry, installation: InstalledOAuthProvider): boolean {
  const { provider } = installation;
  if (provider.redirectUri !== new URL(CALLBACK_PATH, registry.origin).href) return false;

  const endpoints = [
    provider.resource,
    provider.issuer,
    provider.tokenEndpoint,
    provider.authorizationEndpoint,
    provider.revocationEndpoint,
  ];

  return endpoints.every((address) => !registry.settings.privateHostnames.has(new URL(address).hostname));
}

export function unavailable(): never {
  throw new RequestInvalid({
    reason: 'The connection or requested permission is unavailable. Check your connections and try again.',
  });
}

function permittedProvider(selection: Selection, allowedTools: ReadonlyArray<string>) {
  const installation = selection.providers.find((entry) => entry.id === selection.serverId);
  if (installation === undefined || !installed(selection, installation)) return null;
  if (allowedTools.length === 0 || !allowedTools.every((tool) => installation.tools.includes(tool))) return null;

  return installation;
}

export async function consent(selection: Selection, allowedTools: ReadonlyArray<string>): Promise<Consent> {
  const installation = permittedProvider(selection, allowedTools);
  if (installation === null) return unavailable();

  const fingerprint = await oauthBinding(installation);
  const binding = JSON.stringify({ fingerprint, connectionId: crypto.randomUUID(), allowedTools });

  return { ...selection, installation, allowedTools, binding };
}

export async function matchingConsent(selection: Selection, binding: string): Promise<Consent | null> {
  const decoded = decodeBinding(binding);
  if (Result.isFailure(decoded)) return null;

  const { allowedTools, fingerprint } = decoded.success;
  const installation = permittedProvider(selection, allowedTools);
  if (installation === null) return null;
  if ((await oauthBinding(installation)) !== fingerprint) return null;

  return { ...selection, installation, allowedTools, binding };
}

function details({ id, label, tools, provider }: InstalledOAuthProvider) {
  return { id, label, tools, resource: provider.resource, scopes: provider.scopes };
}

export async function listConnections(registry: Registry, owner: Owner) {
  const saved = await registry.records.list({ scope: owner.scope });
  const connections = [];
  for (const record of saved) {
    const selection = { ...registry, ...owner, serverId: record.serverId };
    const current = await matchingConsent(selection, record.binding);

    if (current === null) {
      connections.push({
        id: record.serverId,
        label: record.serverId,
        resource: '',
        scopes: [],
        tools: [],
        allowed_tools: [],
        status: 'unavailable',
      });
      continue;
    }
    connections.push({ ...details(current.installation), allowed_tools: current.allowedTools, status: 'connected' });
  }

  const savedIds = new Set(saved.map((record) => record.serverId));
  for (const installation of registry.providers) {
    if (savedIds.has(installation.id) || !installed(registry, installation)) continue;

    connections.push({ ...details(installation), allowed_tools: [], status: 'available' });
  }

  return { connections };
}
