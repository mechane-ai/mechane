const implementedFamilies: ReadonlySet<string> = new Set([
  'agents',
  'deployment_runs',
  'deployments',
  'environments',
  'files',
  'memory_stores',
  'models',
  'sessions',
  'skills',
  'vaults',
]);

// These are separate Claude inference and administration APIs in the same SDK fixture.
// Explicit families make a new upstream product surface a review decision, including under /organizations.
const otherApiFamilies: ReadonlySet<string> = new Set([
  'messages',
  'organizations/analytics',
  'organizations/api_keys',
  'organizations/claude_tag',
  'organizations/compliance_settings',
  'organizations/cost_report',
  'organizations/external_keys',
  'organizations/federation_issuers',
  'organizations/federation_rules',
  'organizations/invites',
  'organizations/me',
  'organizations/plugin_marketplaces',
  'organizations/plugins',
  'organizations/rate_limits',
  'organizations/rbac_groups',
  'organizations/rbac_roles',
  'organizations/service_accounts',
  'organizations/spend_limit_increase_requests',
  'organizations/spend_limits',
  'organizations/telemetry_destinations',
  'organizations/usage_report',
  'organizations/users',
  'organizations/workspaces',
]);

const betaOnlyFamilies: ReadonlySet<string> = new Set(['files', 'skills']);
const tunnelReason = 'Hosted MCP tunnels are excluded. Connect to an authorized, reachable MCP server.';
const excludedFamilies: ReadonlyMap<string, string> = new Map([
  ['dreams', 'Hosted memory dreams are excluded. Memory stores and ordinary agent sessions are available.'],
  ['organizations/tunnels', tunnelReason],
  [
    'organizations/webhooks',
    'Outbound webhooks and endpoint management are excluded. Stream session events or poll run history.',
  ],
  ['tunnels', tunnelReason],
  ['user_profiles', 'Hosted user profiles and enrollment are excluded. Use the installation identity configuration.'],
]);

type RouteCoverage = {
  readonly path: string;
  readonly beta: boolean;
  readonly served: boolean;
  readonly status: 'implemented' | 'excluded_self_hosted';
  readonly reason: string;
};

export function classifyUpstreamPath(key: string): RouteCoverage | undefined {
  const [, path, family, betaFlag] =
    /^(\/v1\/(organizations\/[^/?]+|[^/?]+)(?:\/[^?]*)?)(\?beta=true)?$/u.exec(key) ?? [];
  const beta = betaFlag !== undefined;

  if (path === undefined || family === undefined) {
    throw new Error(`Unclassified upstream operation path: ${key}`);
  }

  if (otherApiFamilies.has(family)) {
    return undefined;
  }

  const isModels = family === 'models';
  const implemented = implementedFamilies.has(family) && (isModels || beta);
  // Models routes share one canonical path without ?beta=true; the server accepts both beta and non-beta calls.
  const served = isModels ? !beta : implemented;
  let reason = excludedFamilies.get(family);

  if (path.endsWith('/mcp_oauth_validate') && family === 'vaults') {
    reason = 'MCP OAuth validation and token refresh are excluded. The validation endpoint rejects the request.';
  } else if (!beta && betaOnlyFamilies.has(family)) {
    reason = `Managed Agents serves ${family} through the beta routes.`;
  }

  if (reason !== undefined) {
    return { path, beta, served, status: 'excluded_self_hosted', reason };
  }

  if (implemented) {
    return {
      path,
      beta,
      served,
      status: 'implemented',
      reason: 'Implemented in mechane. See the migration guide for configuration and behavioral differences.',
    };
  }

  throw new Error(`Unclassified upstream operation path: ${key}`);
}
