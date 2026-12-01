import type { CredentialKeyring, ManagedDocument, ManagedScope, StoreContext } from '@mechane/authority-store';
import { decryptCredential, encryptCredential, ManagedStoreError, StoredText } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { posix } from 'node:path';
import { canonicalMountKey, resolveFileMount } from './files.ts';
import { resolveMemoryMount } from './memory-stores.ts';
import { COMMIT_SHA, GIT_URL_PATH, validateSessionVaults } from './vault-resources.ts';

const DEPLOYMENT_GIT_PURPOSE = 'mechane.managed-deployment.git.v1';
const DEPLOYMENT_MAX_RESOURCES = 500;
const DEPLOYMENT_MAX_VAULTS = 50;
const MEMORY_MAX_MOUNTS = 8;
const BRANCH_MAX_CHARS = 255;
const REPOSITORY_URL_MAX_CHARS = 2048;
const MOUNT_PATH_MAX_CHARS = 4096;
const GIT_TOKEN_MAX_CHARS = 4096;
const PRINTABLE_ASCII_MIN = 33;
const ASCII_DEL_CODE = 127;
const BRANCH_SPECIAL_CHARS = '~^:?*[\\';
const RESERVED_BRANCH_NAMES: ReadonlySet<string> = new Set(['@', 'HEAD']);
const DISALLOWED_MOUNT_PARTS: ReadonlySet<string> = new Set(['', '.', '..', '.git']);

const ResourceObject = Schema.Record(StoredText, Schema.Unknown);
const VaultIdList = Schema.Array(StoredText);

const GitTokenSecret = Schema.NonEmptyString.check(
  Schema.isMaxLength(GIT_TOKEN_MAX_CHARS),
  Schema.makeFilter((value: string) => !/[\r\n]/.test(value)),
);

const StoredGitTokenRow = Schema.Struct({
  resource_index: Schema.Number,
  url: StoredText,
  key_version: StoredText,
  nonce: StoredText,
  ciphertext: StoredText,
});

type PendingDeploymentGitToken = { readonly resourceIndex: number; readonly url: string; readonly token: string };

type PreparedDeploymentResources = {
  readonly publicResources: ReadonlyArray<ManagedDocument>;
  readonly gitTokens: ReadonlyArray<PendingDeploymentGitToken>;
};

type SingleResourceResult = {
  readonly publicConfiguration: ManagedDocument;
  readonly effectiveMountPath: string;
  readonly pendingToken: PendingDeploymentGitToken | null;
};

type ValidateDeploymentResourcesInput = {
  readonly context: StoreContext;
  readonly scope: ManagedScope;
  readonly resources?: unknown;
  readonly allowedGitHostnames?: ReadonlyArray<string>;
};

type ReplaceGitTokensInput = {
  readonly workspaceId: string;
  readonly deploymentId: string;
  readonly tokens: ReadonlyArray<PendingDeploymentGitToken>;
};

type HydrateDeploymentResourcesInput = {
  readonly workspaceId: string;
  readonly deploymentId: string;
  readonly resources: ReadonlyArray<ManagedDocument>;
};

function hasForbiddenBranchChar(name: string): boolean {
  return Array.from(name).some((char) => {
    const code = char.codePointAt(0) ?? 0;

    return code < PRINTABLE_ASCII_MIN || code === ASCII_DEL_CODE || BRANCH_SPECIAL_CHARS.includes(char);
  });
}

function isValidBranchReference(name: string): boolean {
  const isReserved = name.length === 0 || name.length > BRANCH_MAX_CHARS || RESERVED_BRANCH_NAMES.has(name);
  const hasInvalidBoundary = name.startsWith('-') || name.endsWith('.');
  const hasInvalidSequence = name.includes('..') || name.includes('@{');

  if (isReserved || hasInvalidBoundary || hasInvalidSequence) {
    return false;
  }

  if (hasForbiddenBranchChar(name)) {
    return false;
  }

  return name
    .split('/')
    .every((segment) => segment.length > 0 && !segment.startsWith('.') && !segment.endsWith('.lock'));
}

function validateRepositoryCheckout(value: unknown): ManagedDocument | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (!Schema.is(ResourceObject)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git checkout');
  }

  if (value['type'] === 'branch') {
    const name = value['name'];

    if (typeof name === 'string' && isValidBranchReference(name)) {
      return { type: 'branch', name };
    }
  } else if (value['type'] === 'commit') {
    const sha = value['sha'];

    if (typeof sha === 'string' && COMMIT_SHA.test(sha)) {
      return { type: 'commit', sha };
    }
  }

  throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git checkout');
}

function isValidWorkspaceMount(mountPath: string): boolean {
  if (mountPath.length > MOUNT_PATH_MAX_CHARS || !mountPath.startsWith('/workspace/')) {
    return false;
  }

  if (mountPath.includes('\\') || mountPath.includes('\0')) {
    return false;
  }

  return mountPath
    .split('/')
    .slice(1)
    .every((segment) => !DISALLOWED_MOUNT_PARTS.has(segment.toLowerCase()));
}

function validateRepositoryUrl(rawUrl: unknown, allowedHostnames: ReadonlyArray<string>): URL {
  if (allowedHostnames.length === 0) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Git repository mounts are disabled');
  }

  if (typeof rawUrl !== 'string' || rawUrl.length > REPOSITORY_URL_MAX_CHARS || !URL.canParse(rawUrl)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git repository URL');
  }

  const parsed = new URL(rawUrl);

  const hasDisallowedParts = [parsed.username, parsed.password, parsed.hash, parsed.search].some(
    (part) => part.length > 0,
  );

  const isCanonicalHttps = parsed.protocol === 'https:' && parsed.href === rawUrl;
  const isRepositoryPath = GIT_URL_PATH.test(parsed.pathname) && !parsed.pathname.endsWith('.git');

  if (hasDisallowedParts || !isCanonicalHttps || !isRepositoryPath) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git repository URL');
  }

  if (!allowedHostnames.includes(parsed.host)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Git repository host is not allowed');
  }

  return parsed;
}

function resolvePendingGitToken(
  authorizationToken: unknown,
  resourceIndex: number,
  url: string,
): PendingDeploymentGitToken | null {
  if (authorizationToken === undefined) {
    return null;
  }

  if (!Schema.is(GitTokenSecret)(authorizationToken)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid authorization_token');
  }

  return { resourceIndex, url, token: authorizationToken };
}

function validateRepositoryResource(
  body: ManagedDocument,
  resourceIndex: number,
  allowedHostnames: ReadonlyArray<string>,
): SingleResourceResult {
  const parsed = validateRepositoryUrl(body['url'], allowedHostnames);
  const rawMountPath = body['mount_path'];

  if (rawMountPath !== undefined && rawMountPath !== null && typeof rawMountPath !== 'string') {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git mount path');
  }

  const effectiveMountPath = rawMountPath ?? posix.join('/workspace', posix.basename(parsed.pathname));

  if (!isValidWorkspaceMount(effectiveMountPath)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid Git mount path');
  }

  const checkout = validateRepositoryCheckout(body['checkout']);
  const pendingToken = resolvePendingGitToken(body['authorization_token'], resourceIndex, parsed.href);

  return {
    publicConfiguration: { type: 'github_repository', url: parsed.href, mount_path: rawMountPath ?? null, checkout },
    effectiveMountPath,
    pendingToken,
  };
}

function filePublicConfiguration(fileId: string, rawMountPath: unknown, resolvedMountPath: string): ManagedDocument {
  if (rawMountPath === undefined) {
    return { type: 'file', file_id: fileId };
  }

  if (rawMountPath === null) {
    return { type: 'file', file_id: fileId, mount_path: null };
  }

  return { type: 'file', file_id: fileId, mount_path: resolvedMountPath };
}

async function prepareSingleResource(
  input: {
    readonly context: StoreContext;
    readonly scope: ManagedScope;
    readonly allowedHostnames: ReadonlyArray<string>;
  },
  entry: ManagedDocument,
  index: number,
): Promise<SingleResourceResult> {
  const resourceType = entry['type'];

  if (resourceType === 'github_repository') {
    return validateRepositoryResource(entry, index, input.allowedHostnames);
  }

  if (resourceType === 'file') {
    const resolved = await resolveFileMount({
      context: input.context,
      scope: input.scope,
      fileId: entry['file_id'],
      mountPath: entry['mount_path'],
    });

    return {
      publicConfiguration: filePublicConfiguration(resolved.file_id, entry['mount_path'], resolved.mount_path),
      effectiveMountPath: resolved.mount_path,
      pendingToken: null,
    };
  }

  if (resourceType === 'memory_store') {
    const storeId = entry['memory_store_id'];

    if (typeof storeId !== 'string') {
      throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid memory_store_id');
    }

    const resolved = await resolveMemoryMount({
      context: input.context,
      scope: input.scope,
      storeId,
      access: entry['access'],
      instructions: entry['instructions'],
    });

    return {
      publicConfiguration: {
        type: 'memory_store',
        memory_store_id: resolved.memory_store_id,
        access: resolved.access,
        instructions: resolved.instructions,
      },
      effectiveMountPath: resolved.mount_path,
      pendingToken: null,
    };
  }

  throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Unsupported deployment resource');
}

export async function validateDeploymentVaults(
  context: StoreContext,
  scope: ManagedScope,
  value: unknown,
): Promise<ReadonlyArray<string>> {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Schema.is(VaultIdList)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid vault_ids');
  }

  if (value.length > DEPLOYMENT_MAX_VAULTS) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, `At most ${DEPLOYMENT_MAX_VAULTS} vault_ids are allowed`);
  }

  return await validateSessionVaults(context, scope, value);
}

export async function validateDeploymentResources(
  input: ValidateDeploymentResourcesInput,
): Promise<PreparedDeploymentResources> {
  if (input.resources === undefined || input.resources === null) {
    return { publicResources: [], gitTokens: [] };
  }

  if (!Schema.is(Schema.Array(ResourceObject))(input.resources)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid resources');
  }

  if (input.resources.length > DEPLOYMENT_MAX_RESOURCES) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, `At most ${DEPLOYMENT_MAX_RESOURCES} resources are allowed`);
  }

  const memoryCount = input.resources.filter((entry) => entry['type'] === 'memory_store').length;

  if (memoryCount > MEMORY_MAX_MOUNTS) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Too many memory stores');
  }

  const allowedHostnames = input.allowedGitHostnames ?? [];
  const seenMounts = new Set<string>();
  const publicResources: Array<ManagedDocument> = [];
  const gitTokens: Array<PendingDeploymentGitToken> = [];

  for (const [index, entry] of input.resources.entries()) {
    const prepared = await prepareSingleResource(
      { context: input.context, scope: input.scope, allowedHostnames },
      entry,
      index,
    );

    const mountKey = canonicalMountKey(prepared.effectiveMountPath);

    if (seenMounts.has(mountKey)) {
      throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Duplicate resource mount path');
    }

    seenMounts.add(mountKey);
    publicResources.push(prepared.publicConfiguration);

    if (prepared.pendingToken !== null) {
      gitTokens.push(prepared.pendingToken);
    }
  }

  return { publicResources, gitTokens };
}

export async function replaceDeploymentGitTokens(
  context: StoreContext,
  keyring: CredentialKeyring,
  input: ReplaceGitTokensInput,
): Promise<void> {
  await context.client.query(
    'DELETE FROM mechane.managed_deployment_git_tokens WHERE workspace_id=$1 AND deployment_id=$2',
    [input.workspaceId, input.deploymentId],
  );

  for (const entry of input.tokens) {
    const reference = JSON.stringify([input.deploymentId, entry.resourceIndex, entry.url]);

    const encrypted = await encryptCredential(
      { workspaceId: input.workspaceId, reference, purpose: DEPLOYMENT_GIT_PURPOSE },
      keyring,
      Redacted.make(entry.token),
    );

    await context.client.query(
      `INSERT INTO mechane.managed_deployment_git_tokens
        (workspace_id,deployment_id,resource_index,url,key_version,nonce,ciphertext)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        input.workspaceId,
        input.deploymentId,
        entry.resourceIndex,
        entry.url,
        encrypted.keyVersion,
        encrypted.nonce,
        encrypted.ciphertext,
      ],
    );
  }
}

export async function hydrateDeploymentResources(
  context: StoreContext,
  keyring: CredentialKeyring,
  input: HydrateDeploymentResourcesInput,
): Promise<ReadonlyArray<ManagedDocument>> {
  const hasRepositories = input.resources.some((resource) => resource['type'] === 'github_repository');

  if (!hasRepositories) {
    return input.resources;
  }

  const found = await context.client.query(
    `SELECT resource_index,url,key_version,nonce,ciphertext
       FROM mechane.managed_deployment_git_tokens
      WHERE workspace_id=$1 AND deployment_id=$2
      ORDER BY resource_index ASC`,
    [input.workspaceId, input.deploymentId],
  );

  const rows = Schema.decodeUnknownSync(Schema.Array(StoredGitTokenRow))(found.rows);

  if (rows.length === 0) {
    return input.resources;
  }

  const tokensByIndex = new Map(rows.map((row) => [row.resource_index, row]));
  const hydrated: Array<ManagedDocument> = [];

  for (const [index, resource] of input.resources.entries()) {
    const tokenRow = tokensByIndex.get(index);

    if (resource['type'] === 'github_repository' && tokenRow !== undefined && resource['url'] === tokenRow.url) {
      const reference = JSON.stringify([input.deploymentId, index, tokenRow.url]);

      const decrypted = await decryptCredential(
        { workspaceId: input.workspaceId, reference, purpose: DEPLOYMENT_GIT_PURPOSE },
        keyring,
        { keyVersion: tokenRow.key_version, nonce: tokenRow.nonce, ciphertext: tokenRow.ciphertext },
      );

      hydrated.push({ ...resource, authorization_token: Redacted.value(decrypted) });
    } else {
      hydrated.push(resource);
    }
  }

  return hydrated;
}
