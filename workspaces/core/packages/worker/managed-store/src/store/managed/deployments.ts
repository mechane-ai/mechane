import {
  decodePage,
  isManagedDocument,
  lockWorkspace,
  managedBudgetCents,
  managedId,
  ManagedStoreError,
  pageSize,
  StoredText,
  StoredTimestamp,
} from '@mechane/authority-store';
import type {
  CredentialKeyring,
  ManagedDocument,
  ManagedPageQuery,
  ManagedScope,
  StoreContext,
} from '@mechane/authority-store';
import { HttpStatusCode, isWellFormedText } from '@mechane/records';
import { Schema } from 'effect';
import { pinManagedAgent } from './agent-pins.ts';
import { createManagedDeploymentDispatchStore } from './deployment-dispatch.ts';
import {
  hydrateDeploymentResources,
  replaceDeploymentGitTokens,
  validateDeploymentResources,
  validateDeploymentVaults,
} from './deployment-resources.ts';
import { createManagedDeploymentRunStore } from './deployment-runs.ts';
import {
  computeJitterSeconds,
  computeUpcomingRuns,
  nextCronOccurrence,
  validateDeploymentSchedule,
} from './deployment-schedule.ts';
import { sessionAgent } from './session-configuration.ts';
import { requireBudgetable } from './session-create.ts';
import type { BudgetModelValidator } from './session-create.ts';
import { describeSkillMounts } from './skill-mounts.ts';
import { checkedMetadata, pageRows, patchMetadata } from './vault-fields.ts';

const DEPLOYMENT_NAME_MAX_CHARS = 256;
const DEPLOYMENT_DESCRIPTION_MAX_CHARS = 2048;
const INITIAL_EVENT_MIN_ITEMS = 1;
const INITIAL_EVENT_MAX_ITEMS = 50;
const UPCOMING_RUNS_COUNT = 5;

const ALLOWED_INITIAL_EVENT_TYPES: ReadonlySet<unknown> = new Set([
  'user.message',
  'user.define_outcome',
  'system.message',
]);

const CleanText = Schema.String.check(
  isWellFormedText,
  Schema.makeFilter((text: string) => !text.includes('\0')),
);

const DeploymentName = CleanText.check(Schema.isMinLength(1), Schema.isMaxLength(DEPLOYMENT_NAME_MAX_CHARS));
const DeploymentDescription = CleanText.check(Schema.isMaxLength(DEPLOYMENT_DESCRIPTION_MAX_CHARS));
const DocumentSchema = Schema.Record(StoredText, Schema.Unknown);

const PausedReasonSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal('manual') }),
  Schema.Struct({ type: Schema.Literal('error'), error: Schema.Struct({ type: StoredText }) }),
]);

const DeploymentRow = Schema.Struct({
  id: StoredText,
  creator_id: StoredText,
  name: StoredText,
  description: Schema.NullOr(StoredText),
  agent_id: StoredText,
  agent_version: Schema.Number,
  environment_id: StoredText,
  vault_ids: Schema.Array(StoredText),
  initial_events: Schema.Array(DocumentSchema),
  resources: Schema.Array(DocumentSchema),
  metadata: Schema.Record(StoredText, StoredText),
  budget_cents: Schema.NullOr(StoredText),
  schedule_expression: Schema.NullOr(StoredText),
  schedule_timezone: Schema.NullOr(StoredText),
  jitter_seconds: Schema.Number,
  next_scheduled_at: Schema.NullOr(StoredTimestamp),
  last_run_at: Schema.NullOr(StoredTimestamp),
  status: Schema.Literals(['active', 'paused']),
  paused_reason: Schema.NullOr(PausedReasonSchema),
  created_at: StoredTimestamp,
  updated_at: StoredTimestamp,
  archived_at: Schema.NullOr(StoredTimestamp),
});

type DeploymentRow = typeof DeploymentRow.Type;

export type DeploymentRecord = ManagedDocument & {
  readonly id: string;
  readonly type: 'deployment';
  readonly name: string;
  readonly description: string | null;
  readonly agent: { readonly type: 'agent'; readonly id: string; readonly version: number };
  readonly environment_id: string;
  readonly vault_ids: ReadonlyArray<string>;
  readonly initial_events: ReadonlyArray<ManagedDocument>;
  readonly resources: ReadonlyArray<ManagedDocument>;
  readonly metadata: Readonly<Record<string, string>>;
  readonly budget?: {
    readonly type: 'limit';
    readonly max_list_cost: { readonly amount: string; readonly currency: 'USD' };
  };
  readonly schedule: {
    readonly type: 'cron';
    readonly expression: string;
    readonly timezone: string;
    readonly last_run_at: string | null;
    readonly upcoming_runs_at: ReadonlyArray<string>;
  } | null;
  readonly status: 'active' | 'paused';
  readonly paused_reason: DeploymentRow['paused_reason'];
  readonly created_at: string;
  readonly updated_at: string;
  readonly archived_at: string | null;
};

export type CreateDeployment = {
  readonly scope: ManagedScope;
  readonly body: ManagedDocument;
  readonly allowedGitHostnames?: ReadonlyArray<string>;
  readonly validatePinnedAgent?: (agent: ManagedDocument) => void;
  readonly validateBudgetModels?: BudgetModelValidator;
};

export type UpdateDeployment = CreateDeployment & { readonly id: string };

export type DeploymentTarget = { readonly scope: ManagedScope; readonly id: string };

export type DeploymentListQuery = ManagedPageQuery & {
  readonly agentId?: string;
  readonly status?: 'active' | 'paused';
};

type DeploymentListInput = { readonly scope: ManagedScope; readonly query?: DeploymentListQuery };

export type DeploymentExecutionSpecification = {
  readonly deploymentId: string;
  readonly creatorId: string;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly environmentId: string;
  readonly environmentState: 'active' | 'archived' | 'missing';
  readonly status: 'active' | 'paused';
  readonly sessionInput: {
    readonly scope: ManagedScope;
    readonly agentId: string;
    readonly version: number;
    readonly environmentId: string;
    readonly deploymentId: string;
    readonly initialEvents: ReadonlyArray<ManagedDocument>;
    readonly configuration: ManagedDocument;
  };
};

type AgentReference = { readonly id: string; readonly version?: number };

function hasProvidedField(body: ManagedDocument, key: string): boolean {
  return Object.hasOwn(body, key) && body[key] !== undefined;
}

function checkedDeploymentName(value: unknown): string {
  if (!Schema.is(DeploymentName)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid deployment name');
  }

  return value;
}

function checkedCreateDescription(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (!Schema.is(DeploymentDescription)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid deployment description');
  }

  return value;
}

function checkedUpdateDescription(value: unknown): string | null {
  if (value === null || value === '') {
    return null;
  }

  if (!Schema.is(DeploymentDescription)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid deployment description');
  }

  return value;
}

function parseAgentReference(value: unknown): AgentReference {
  if (typeof value === 'string') {
    if (value.length === 0 || value.includes('\0')) {
      throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid agent');
    }

    return { id: value };
  }

  if (!isManagedDocument(value) || value['type'] !== 'agent') {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid agent');
  }

  const id = value['id'];

  if (typeof id !== 'string' || id.length === 0 || id.includes('\0')) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid agent');
  }

  const version = value['version'];

  if (version === undefined) {
    return { id };
  }

  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid agent version');
  }

  return { id, version };
}

function checkedEnvironmentId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0')) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid environment_id');
  }

  return value;
}

function checkedDeploymentInitialEvents(value: unknown): ReadonlyArray<ManagedDocument> {
  if (
    !Schema.is(Schema.Array(DocumentSchema))(value) ||
    value.length < INITIAL_EVENT_MIN_ITEMS ||
    value.length > INITIAL_EVENT_MAX_ITEMS
  ) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'initial_events must contain between 1 and 50 events');
  }

  for (const event of value) {
    if (!ALLOWED_INITIAL_EVENT_TYPES.has(event['type'])) {
      throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Unsupported initial event');
    }
  }

  return value;
}

function nextScheduleIso(expression: string | null, timezone: string | null): string | null {
  if (expression === null || timezone === null) {
    return null;
  }

  const next = nextCronOccurrence(expression, timezone, new Date());

  return next?.toISOString() ?? null;
}

async function checkEnvironmentState(
  context: StoreContext,
  workspaceId: string,
  environmentId: string,
): Promise<'active' | 'archived' | 'missing'> {
  const result = await context.client.query<{ readonly archived_at: string | null }>(
    'SELECT archived_at FROM mechane.managed_environments WHERE workspace_id=$1 AND id=$2 FOR SHARE',
    [workspaceId, environmentId],
  );

  const row = result.rows[0];

  if (row === undefined) {
    return 'missing';
  }

  if (row.archived_at !== null) {
    return 'archived';
  }

  return 'active';
}

async function requireActiveEnvironment(
  context: StoreContext,
  workspaceId: string,
  environmentId: string,
): Promise<void> {
  const state = await checkEnvironmentState(context, workspaceId, environmentId);

  if (state === 'missing') {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Environment not found');
  }

  if (state === 'archived') {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Cannot use an archived environment');
  }
}

async function cancelPendingDispatches(
  context: StoreContext,
  workspaceId: string,
  deploymentId: string,
): Promise<void> {
  await context.client.query(
    `UPDATE mechane.managed_deployment_dispatches
        SET state='cancelled',dispatch_id=NULL,dispatch_until=NULL
      WHERE workspace_id=$1 AND deployment_id=$2 AND state='pending'`,
    [workspaceId, deploymentId],
  );
}

async function loadDeployment(
  context: StoreContext,
  target: DeploymentTarget,
  shouldLockForUpdate = false,
): Promise<DeploymentRow> {
  const values = [target.scope.workspaceId, target.scope.principalId, target.scope.isAdmin, target.id];

  async function queryRow() {
    if (shouldLockForUpdate) {
      return await context.client.query(
        `SELECT id,creator_id,name,description,agent_id,agent_version,environment_id,
                vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                status,paused_reason,created_at,updated_at,archived_at
           FROM mechane.managed_deployments
          WHERE workspace_id=$1 AND (creator_id=$2 OR $3::boolean) AND id=$4
          FOR UPDATE`,
        values,
      );
    }

    return await context.client.query(
      `SELECT id,creator_id,name,description,agent_id,agent_version,environment_id,
              vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
              schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
              status,paused_reason,created_at,updated_at,archived_at
         FROM mechane.managed_deployments
        WHERE workspace_id=$1 AND (creator_id=$2 OR $3::boolean) AND id=$4`,
      values,
    );
  }

  const result = await queryRow();

  if (result.rows.length === 0) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Deployment not found');
  }

  return Schema.decodeUnknownSync(DeploymentRow)(result.rows[0]);
}

function renderSchedule(row: DeploymentRow): DeploymentRecord['schedule'] {
  if (row.schedule_expression === null || row.schedule_timezone === null) {
    return null;
  }

  let upcomingRuns: ReadonlyArray<string> = [];

  if (row.archived_at === null) {
    upcomingRuns = computeUpcomingRuns(row.schedule_expression, row.schedule_timezone, new Date(), UPCOMING_RUNS_COUNT);
  }

  return {
    type: 'cron',
    expression: row.schedule_expression,
    timezone: row.schedule_timezone,
    last_run_at: row.last_run_at,
    upcoming_runs_at: upcomingRuns,
  };
}

function renderDeployment(row: DeploymentRow): DeploymentRecord {
  const base: DeploymentRecord = {
    id: row.id,
    type: 'deployment',
    name: row.name,
    description: row.description,
    agent: { type: 'agent', id: row.agent_id, version: row.agent_version },
    environment_id: row.environment_id,
    vault_ids: row.vault_ids,
    initial_events: row.initial_events,
    resources: row.resources,
    metadata: row.metadata,
    schedule: renderSchedule(row),
    status: row.status,
    paused_reason: row.paused_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
    archived_at: row.archived_at,
  };

  if (row.budget_cents !== null) {
    return { ...base, budget: { type: 'limit', max_list_cost: { amount: row.budget_cents, currency: 'USD' } } };
  }

  return base;
}

async function pinAndValidateAgent(
  transaction: StoreContext,
  input: {
    readonly scope: ManagedScope;
    readonly reference: AgentReference;
    readonly validatePinnedAgent?: ((agent: ManagedDocument) => void) | undefined;
  },
) {
  const pinned = await pinManagedAgent({
    context: transaction,
    scope: input.scope,
    id: input.reference.id,
    version: input.reference.version,
  });

  const agent = sessionAgent(pinned.agent);

  input.validatePinnedAgent?.(agent);

  await describeSkillMounts({ context: transaction, workspaceId: input.scope.workspaceId, agent });

  const version = agent['version'];

  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid pinned agent version');
  }

  return { agent, id: input.reference.id, version };
}

function buildSessionInput(
  row: DeploymentRow,
  scope: ManagedScope,
  hydratedResources: ReadonlyArray<ManagedDocument>,
): DeploymentExecutionSpecification['sessionInput'] {
  let configuration: ManagedDocument = {
    title: row.name,
    metadata: row.metadata,
    vault_ids: row.vault_ids,
    resources: hydratedResources,
  };

  if (row.budget_cents !== null) {
    configuration = {
      ...configuration,
      budget: { type: 'limit', max_list_cost: { amount: row.budget_cents, currency: 'USD' } },
    };
  }

  return {
    scope,
    agentId: row.agent_id,
    version: row.agent_version,
    environmentId: row.environment_id,
    deploymentId: row.id,
    initialEvents: row.initial_events,
    configuration,
  };
}

async function validateResourcesInput(
  transaction: StoreContext,
  input: Pick<CreateDeployment, 'scope' | 'body' | 'allowedGitHostnames'>,
) {
  if (input.allowedGitHostnames === undefined) {
    return await validateDeploymentResources({
      context: transaction,
      scope: input.scope,
      resources: input.body['resources'],
    });
  }

  return await validateDeploymentResources({
    context: transaction,
    scope: input.scope,
    resources: input.body['resources'],
    allowedGitHostnames: input.allowedGitHostnames,
  });
}

async function createDeployment(
  transaction: StoreContext,
  keyring: CredentialKeyring,
  input: CreateDeployment,
): Promise<DeploymentRecord> {
  const { scope, body } = input;

  await lockWorkspace({ client: transaction.client, workspaceId: scope.workspaceId });

  const name = checkedDeploymentName(body['name']);
  const description = checkedCreateDescription(body['description']);
  const agentReference = parseAgentReference(body['agent']);
  const environmentId = checkedEnvironmentId(body['environment_id']);
  const initialEvents = checkedDeploymentInitialEvents(body['initial_events']);
  const metadata = checkedMetadata(body['metadata']);
  const budgetCents = managedBudgetCents(body['budget']);
  const schedule = validateDeploymentSchedule(body['schedule']);

  const pinned = await pinAndValidateAgent(transaction, {
    scope,
    reference: agentReference,
    validatePinnedAgent: input.validatePinnedAgent,
  });

  if (budgetCents !== null) {
    await requireBudgetable(pinned.agent, input.validateBudgetModels);
  }

  await requireActiveEnvironment(transaction, scope.workspaceId, environmentId);

  const vaultIds = await validateDeploymentVaults(transaction, scope, body['vault_ids']);
  const preparedResources = await validateResourcesInput(transaction, input);
  const id = managedId('depl');
  const jitterSeconds = computeJitterSeconds(id);
  const nextScheduledAt = nextScheduleIso(schedule?.expression ?? null, schedule?.timezone ?? null);

  const inserted = await transaction.client.query(
    `INSERT INTO mechane.managed_deployments
      (workspace_id,id,creator_id,name,description,agent_id,agent_version,environment_id,
       vault_ids,initial_events,resources,metadata,budget_cents,
       schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17)
     RETURNING id,creator_id,name,description,agent_id,agent_version,environment_id,
               vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
               schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
               status,paused_reason,created_at,updated_at,archived_at`,
    [
      scope.workspaceId,
      id,
      scope.principalId,
      name,
      description,
      pinned.id,
      pinned.version,
      environmentId,
      vaultIds,
      JSON.stringify(initialEvents),
      JSON.stringify(preparedResources.publicResources),
      JSON.stringify(metadata),
      budgetCents,
      schedule?.expression ?? null,
      schedule?.timezone ?? null,
      jitterSeconds,
      nextScheduledAt,
    ],
  );

  if (preparedResources.gitTokens.length > 0) {
    await replaceDeploymentGitTokens(transaction, keyring, {
      workspaceId: scope.workspaceId,
      deploymentId: id,
      tokens: preparedResources.gitTokens,
    });
  }

  return renderDeployment(Schema.decodeUnknownSync(DeploymentRow)(inserted.rows[0]));
}

async function resolveUpdatedAgentAndBudget(
  transaction: StoreContext,
  current: DeploymentRow,
  input: UpdateDeployment,
): Promise<{ readonly agentId: string; readonly agentVersion: number; readonly budgetCents: string | null }> {
  const { scope, body } = input;
  const isAgentUpdated = hasProvidedField(body, 'agent');
  const isBudgetUpdated = hasProvidedField(body, 'budget');

  let budgetCents = current.budget_cents;

  if (isBudgetUpdated) {
    budgetCents = managedBudgetCents(body['budget']);
  }

  if (isAgentUpdated) {
    const pinned = await pinAndValidateAgent(transaction, {
      scope,
      reference: parseAgentReference(body['agent']),
      validatePinnedAgent: input.validatePinnedAgent,
    });

    if (budgetCents !== null) {
      await requireBudgetable(pinned.agent, input.validateBudgetModels);
    }

    return { agentId: pinned.id, agentVersion: pinned.version, budgetCents };
  }

  if (budgetCents !== null && isBudgetUpdated) {
    const loaded = await pinAndValidateAgent(transaction, {
      scope,
      reference: { id: current.agent_id, version: current.agent_version },
      validatePinnedAgent: input.validatePinnedAgent,
    });

    await requireBudgetable(loaded.agent, input.validateBudgetModels);
  }

  return { agentId: current.agent_id, agentVersion: current.agent_version, budgetCents };
}

type PreparedDeploymentResourcesUpdate =
  | { readonly isUpdated: false; readonly resources: ReadonlyArray<ManagedDocument> }
  | {
      readonly isUpdated: true;
      readonly resources: ReadonlyArray<ManagedDocument>;
      readonly gitTokens: Awaited<ReturnType<typeof validateDeploymentResources>>['gitTokens'];
    };

async function resolveUpdatedResources(
  transaction: StoreContext,
  current: DeploymentRow,
  input: UpdateDeployment,
): Promise<PreparedDeploymentResourcesUpdate> {
  if (!hasProvidedField(input.body, 'resources')) {
    return { isUpdated: false, resources: current.resources };
  }

  const prepared = await validateResourcesInput(transaction, input);

  return { isUpdated: true, resources: prepared.publicResources, gitTokens: prepared.gitTokens };
}

async function updateDeployment(
  transaction: StoreContext,
  keyring: CredentialKeyring,
  input: UpdateDeployment,
): Promise<DeploymentRecord> {
  const { scope, id, body } = input;

  await lockWorkspace({ client: transaction.client, workspaceId: scope.workspaceId });

  const current = await loadDeployment(transaction, { scope, id }, true);

  if (current.archived_at !== null) {
    throw new ManagedStoreError(HttpStatusCode.Conflict, 'Archived deployments are read-only');
  }

  let name = current.name;

  if (hasProvidedField(body, 'name')) {
    name = checkedDeploymentName(body['name']);
  }

  let description = current.description;

  if (hasProvidedField(body, 'description')) {
    description = checkedUpdateDescription(body['description']);
  }

  const { agentId, agentVersion, budgetCents } = await resolveUpdatedAgentAndBudget(transaction, current, input);

  let environmentId = current.environment_id;

  if (hasProvidedField(body, 'environment_id')) {
    environmentId = checkedEnvironmentId(body['environment_id']);

    await requireActiveEnvironment(transaction, scope.workspaceId, environmentId);
  }

  let initialEvents = current.initial_events;

  if (hasProvidedField(body, 'initial_events')) {
    initialEvents = checkedDeploymentInitialEvents(body['initial_events']);
  }

  let vaultIds = current.vault_ids;

  if (hasProvidedField(body, 'vault_ids')) {
    vaultIds = await validateDeploymentVaults(transaction, scope, body['vault_ids']);
  }

  const resourceUpdate = await resolveUpdatedResources(transaction, current, input);

  let metadata = current.metadata;

  if (hasProvidedField(body, 'metadata')) {
    metadata = patchMetadata(current.metadata, body['metadata']);
  }

  let scheduleExpression = current.schedule_expression;
  let scheduleTimezone = current.schedule_timezone;
  let nextScheduledAt = current.next_scheduled_at;
  let shouldCancelDispatches = false;

  if (hasProvidedField(body, 'schedule')) {
    const nextSchedule = validateDeploymentSchedule(body['schedule']);

    if (nextSchedule === null) {
      scheduleExpression = null;
      scheduleTimezone = null;
      nextScheduledAt = null;
      shouldCancelDispatches = true;
    } else {
      scheduleExpression = nextSchedule.expression;
      scheduleTimezone = nextSchedule.timezone;

      if (
        current.schedule_expression !== nextSchedule.expression ||
        current.schedule_timezone !== nextSchedule.timezone
      ) {
        nextScheduledAt = nextScheduleIso(nextSchedule.expression, nextSchedule.timezone);
        shouldCancelDispatches = true;
      }
    }
  }

  if (shouldCancelDispatches) {
    await cancelPendingDispatches(transaction, scope.workspaceId, id);
  }

  const updated = await transaction.client.query(
    `UPDATE mechane.managed_deployments
        SET name=$3,description=$4,agent_id=$5,agent_version=$6,environment_id=$7,
            vault_ids=$8::text[],initial_events=$9::jsonb,resources=$10::jsonb,metadata=$11::jsonb,
            budget_cents=$12,schedule_expression=$13,schedule_timezone=$14,next_scheduled_at=$15,
            updated_at=now()
      WHERE workspace_id=$1 AND id=$2
      RETURNING id,creator_id,name,description,agent_id,agent_version,environment_id,
                vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                status,paused_reason,created_at,updated_at,archived_at`,
    [
      scope.workspaceId,
      id,
      name,
      description,
      agentId,
      agentVersion,
      environmentId,
      vaultIds,
      JSON.stringify(initialEvents),
      JSON.stringify(resourceUpdate.resources),
      JSON.stringify(metadata),
      budgetCents,
      scheduleExpression,
      scheduleTimezone,
      nextScheduledAt,
    ],
  );

  if (resourceUpdate.isUpdated) {
    await replaceDeploymentGitTokens(transaction, keyring, {
      workspaceId: scope.workspaceId,
      deploymentId: id,
      tokens: resourceUpdate.gitTokens,
    });
  }

  return renderDeployment(Schema.decodeUnknownSync(DeploymentRow)(updated.rows[0]));
}

export function createManagedDeploymentStore(context: StoreContext, keyring: CredentialKeyring) {
  return {
    create: (input: CreateDeployment) => context.atomic((transaction) => createDeployment(transaction, keyring, input)),
    update: (input: UpdateDeployment) => context.atomic((transaction) => updateDeployment(transaction, keyring, input)),
    get: async (target: DeploymentTarget): Promise<DeploymentRecord> =>
      renderDeployment(await loadDeployment(context, target)),

    async list({ scope, query = {} }: DeploymentListInput) {
      if (query.status !== undefined && query.includeArchived === true) {
        throw new ManagedStoreError(HttpStatusCode.BadRequest, 'status cannot be combined with include_archived=true');
      }

      const limit = pageSize(query);
      const cursor = decodePage(query.page);

      const result = await context.client.query(
        `SELECT id,creator_id,name,description,agent_id,agent_version,environment_id,
                vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                status,paused_reason,created_at,updated_at,archived_at
           FROM mechane.managed_deployments
          WHERE workspace_id=$1 AND (creator_id=$2 OR $3::boolean)
            AND (archived_at IS NULL OR $4::boolean)
            AND ($5::text IS NULL OR agent_id=$5)
            AND ($6::text IS NULL OR status=$6)
            AND ($7::timestamptz IS NULL OR created_at >= $7)
            AND ($8::timestamptz IS NULL OR created_at <= $8)
            AND ($9::timestamptz IS NULL OR (created_at,id) < ($9,$10::text))
          ORDER BY created_at DESC,id DESC
          LIMIT $11`,
        [
          scope.workspaceId,
          scope.principalId,
          scope.isAdmin,
          query.includeArchived ?? false,
          query.agentId ?? null,
          query.status ?? null,
          query.createdAfter ?? null,
          query.createdBefore ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          limit + 1,
        ],
      );

      const rows = Schema.decodeUnknownSync(Schema.Array(DeploymentRow))(result.rows);

      return pageRows(rows.map(renderDeployment), limit);
    },

    pause: (target: DeploymentTarget): Promise<DeploymentRecord> =>
      context.atomic(async (transaction) => {
        const current = await loadDeployment(transaction, target, true);

        if (current.archived_at !== null) {
          throw new ManagedStoreError(HttpStatusCode.Conflict, 'Archived deployments cannot be paused');
        }

        if (current.status === 'paused' && current.paused_reason?.type === 'manual') {
          return renderDeployment(current);
        }

        await cancelPendingDispatches(transaction, target.scope.workspaceId, target.id);

        const updated = await transaction.client.query(
          `UPDATE mechane.managed_deployments
              SET status='paused',paused_reason=$3::jsonb,updated_at=now()
            WHERE workspace_id=$1 AND id=$2
            RETURNING id,creator_id,name,description,agent_id,agent_version,environment_id,
                      vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                      schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                      status,paused_reason,created_at,updated_at,archived_at`,
          [target.scope.workspaceId, target.id, JSON.stringify({ type: 'manual' })],
        );

        return renderDeployment(Schema.decodeUnknownSync(DeploymentRow)(updated.rows[0]));
      }),

    unpause: (target: DeploymentTarget): Promise<DeploymentRecord> =>
      context.atomic(async (transaction) => {
        const current = await loadDeployment(transaction, target, true);

        if (current.archived_at !== null) {
          throw new ManagedStoreError(HttpStatusCode.Conflict, 'Archived deployments cannot be unpaused');
        }

        const nextScheduledAt = nextScheduleIso(current.schedule_expression, current.schedule_timezone);

        const updated = await transaction.client.query(
          `UPDATE mechane.managed_deployments
              SET status='active',paused_reason=NULL,next_scheduled_at=$3,updated_at=now()
            WHERE workspace_id=$1 AND id=$2
            RETURNING id,creator_id,name,description,agent_id,agent_version,environment_id,
                      vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                      schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                      status,paused_reason,created_at,updated_at,archived_at`,
          [target.scope.workspaceId, target.id, nextScheduledAt],
        );

        return renderDeployment(Schema.decodeUnknownSync(DeploymentRow)(updated.rows[0]));
      }),

    archive: (target: DeploymentTarget): Promise<DeploymentRecord> =>
      context.atomic(async (transaction) => {
        const current = await loadDeployment(transaction, target, true);

        if (current.archived_at !== null) {
          return renderDeployment(current);
        }

        await cancelPendingDispatches(transaction, target.scope.workspaceId, target.id);
        await replaceDeploymentGitTokens(transaction, keyring, {
          workspaceId: target.scope.workspaceId,
          deploymentId: target.id,
          tokens: [],
        });

        const updated = await transaction.client.query(
          `UPDATE mechane.managed_deployments
              SET archived_at=now(),status='active',paused_reason=NULL,next_scheduled_at=NULL,updated_at=now()
            WHERE workspace_id=$1 AND id=$2
            RETURNING id,creator_id,name,description,agent_id,agent_version,environment_id,
                      vault_ids,initial_events,resources,metadata,budget_cents::text AS budget_cents,
                      schedule_expression,schedule_timezone,jitter_seconds,next_scheduled_at,last_run_at,
                      status,paused_reason,created_at,updated_at,archived_at`,
          [target.scope.workspaceId, target.id],
        );

        return renderDeployment(Schema.decodeUnknownSync(DeploymentRow)(updated.rows[0]));
      }),

    async getExecutionSpecification(target: DeploymentTarget): Promise<DeploymentExecutionSpecification> {
      const row = await loadDeployment(context, target);

      if (row.archived_at !== null) {
        throw new ManagedStoreError(HttpStatusCode.Conflict, 'Archived deployments cannot be run');
      }

      const environmentState = await checkEnvironmentState(context, target.scope.workspaceId, row.environment_id);

      const hydratedResources = await hydrateDeploymentResources(context, keyring, {
        workspaceId: target.scope.workspaceId,
        deploymentId: row.id,
        resources: row.resources,
      });

      return {
        deploymentId: row.id,
        creatorId: row.creator_id,
        agentId: row.agent_id,
        agentVersion: row.agent_version,
        environmentId: row.environment_id,
        environmentState,
        status: row.status,
        sessionInput: buildSessionInput(row, target.scope, hydratedResources),
      };
    },

    runs: createManagedDeploymentRunStore(context),
    dispatch: createManagedDeploymentDispatchStore(context),
  };
}
