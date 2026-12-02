import Anthropic from '@anthropic-ai/sdk';
import { parseArgs } from 'node:util';
import { runMigration } from '../src/managed-agents/migration-application.ts';

const { values } = parseArgs({ options: { 'allow-remote': { type: 'boolean' } } });

/** @param {string} name Destination variable to read. */
function setting(name) {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Set ${name} for the destination workspace`);
  }
  return value;
}

const origin = new URL(setting('ANTHROPIC_BASE_URL'));
const local = ['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname);
if (
  !['https:', 'http:'].includes(origin.protocol) ||
  origin.username !== '' ||
  origin.password !== '' ||
  origin.pathname !== '/' ||
  origin.search !== '' ||
  origin.hash !== ''
) {
  throw new Error('ANTHROPIC_BASE_URL must be an HTTP(S) origin without credentials, path, query or fragment');
}
if (!local && (values['allow-remote'] !== true || origin.protocol !== 'https:')) {
  throw new Error('Use --allow-remote with an explicit HTTPS origin for a remote qualification workspace');
}
const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID;
const defaultHeaders = {};
if (workspaceId !== undefined && workspaceId !== '') {
  defaultHeaders['anthropic-workspace-id'] = workspaceId;
}
const client = new Anthropic({
  baseURL: origin.origin,
  apiKey: setting('ANTHROPIC_API_KEY'),
  authToken: null,
  maxRetries: 0,
  timeout: 30_000,
  defaultHeaders,
});
const result = await runMigration({
  client,
  model: setting('MIGRATION_MODEL'),
  environmentId: setting('MIGRATION_ENVIRONMENT_ID'),
});
process.stdout.write(`${JSON.stringify(result)}\n`);
