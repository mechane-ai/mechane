import Anthropic, { toFile } from '@anthropic-ai/sdk';
import type { DeploymentRunListParams } from '@anthropic-ai/sdk/resources/beta/deployment-runs';
import type { BetaManagedAgentsDeployment } from '@anthropic-ai/sdk/resources/beta/deployments';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { createAccount, requireFixtures, waitFor } from '@mechane/testing';
import type { ScenarioInput } from '@mechane/testing';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { runMigration } from './migration-application.ts';

const GIT_HOST = 'scm.example.test';
const UPCOMING_RUNS_EXPECTED = 5;
const EXPECTED_AGENT_VERSION_INITIAL = 1;
const EXPECTED_AGENT_VERSION_UPDATED = 2;
const EXPECTED_TOTAL_RUNS = 3;
const SCHEDULE_TICK_TIMEOUT_MS = 135_000;
const MINIMUM_SCHEDULE_JITTER_MS = 5000;
const SESSION_EVENTS_TIMEOUT_MS = 30_000;
const CRON_EXPRESSION = '0 9 * * 1-5';
const CRON_TIMEZONE = 'America/Los_Angeles';
const EVERY_MINUTE_CRON = '* * * * *';
const BUDGET_LIMIT = { type: 'limit', max_list_cost: { amount: '500', currency: 'USD' } } as const;

type DeploymentFixtures = {
  readonly owner: Anthropic;
  readonly other: Anthropic;
  readonly ownerToken: string;
  readonly origin: URL;
  readonly marker: string;
  readonly promptText: string;
  readonly canaryToken: string;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly childAgentId: string;
  readonly environmentId: string;
  readonly vaultId: string;
  readonly memoryStoreId: string;
  readonly fileId: string;
};

function isExpectedStatus(cause: unknown, allowed: ReadonlyArray<number>): boolean {
  if (typeof cause !== 'object' || cause === null || !('status' in cause)) {
    return false;
  }

  return typeof cause.status === 'number' && allowed.includes(cause.status);
}

function createSdkClient(origin: URL, apiKey: string): Anthropic {
  return new Anthropic({ baseURL: origin.origin, apiKey, maxRetries: 0 });
}

async function assertInvalidSchedulesRejected(fixtures: DeploymentFixtures): Promise<void> {
  const invalidSchedules = [
    { type: 'cron', expression: '@daily', timezone: 'UTC' },
    { type: 'cron', expression: '0 0 9 * * 1-5', timezone: 'UTC' },
    { type: 'cron', expression: CRON_EXPRESSION, timezone: 'Mars/Phobos' },
  ] as const;

  for (const schedule of invalidSchedules) {
    await assert.rejects(
      fixtures.owner.beta.deployments.create({
        name: `invalid-${fixtures.marker}`,
        agent: fixtures.agentId,
        environment_id: fixtures.environmentId,
        initial_events: [{ type: 'user.message', content: [{ type: 'text', text: fixtures.promptText }] }],
        schedule,
      }),
      { status: HttpStatusCode.BadRequest },
    );
  }
}

async function createAndVerifyDeployment(fixtures: DeploymentFixtures): Promise<BetaManagedAgentsDeployment> {
  await assertInvalidSchedulesRejected(fixtures);

  const created = await fixtures.owner.beta.deployments.create({
    name: `deploy-${fixtures.marker}`,
    description: 'initial description',
    agent: fixtures.agentId,
    environment_id: fixtures.environmentId,
    vault_ids: [fixtures.vaultId],
    resources: [
      {
        type: 'memory_store',
        memory_store_id: fixtures.memoryStoreId,
        access: 'read_only',
        instructions: 'Use deployment notes',
      },
      { type: 'file', file_id: fixtures.fileId, mount_path: '/uploads/brief.txt' },
      { type: 'github_repository', url: `https://${GIT_HOST}/team/repo`, authorization_token: fixtures.canaryToken },
    ],
    initial_events: [{ type: 'user.message', content: [{ type: 'text', text: fixtures.promptText }] }],
    metadata: { keep: 'initial', drop: 'remove-me' },
    budget: BUDGET_LIMIT,
    schedule: { type: 'cron', expression: CRON_EXPRESSION, timezone: CRON_TIMEZONE },
  });

  assert.match(created.id, /^depl_/u);
  assert.equal(created.type, 'deployment');
  assert.deepEqual(created.agent, { type: 'agent', id: fixtures.agentId, version: EXPECTED_AGENT_VERSION_INITIAL });
  assert.equal(created.environment_id, fixtures.environmentId);
  assert.deepEqual(created.vault_ids, [fixtures.vaultId]);
  assert.equal(created.status, 'active');
  assert.equal(created.paused_reason, null);
  assert.equal(created.archived_at, null);
  assert.deepEqual(created.budget, BUDGET_LIMIT);
  assert.deepEqual(created.metadata, { keep: 'initial', drop: 'remove-me' });
  assert.ok(created.schedule !== null);
  assert.equal(created.schedule.type, 'cron');
  assert.equal(created.schedule.expression, CRON_EXPRESSION);
  assert.equal(created.schedule.timezone, CRON_TIMEZONE);
  assert.equal(created.schedule.last_run_at, null);
  assert.equal(created.schedule.upcoming_runs_at?.length, UPCOMING_RUNS_EXPECTED);
  assert.equal(JSON.stringify(created).includes(fixtures.canaryToken), false);

  return created;
}

async function verifyReadListAndUpdate(
  fixtures: DeploymentFixtures,
  created: BetaManagedAgentsDeployment,
): Promise<BetaManagedAgentsDeployment> {
  const retrieved = await fixtures.owner.beta.deployments.retrieve(created.id);

  assert.equal(retrieved.id, created.id);
  assert.deepEqual(retrieved.agent, created.agent);
  assert.equal(JSON.stringify(retrieved).includes(fixtures.canaryToken), false);

  await assert.rejects(fixtures.other.beta.deployments.retrieve(created.id), (cause) =>
    isExpectedStatus(cause, [HttpStatusCode.Forbidden, HttpStatusCode.NotFound]),
  );

  const listed = await fixtures.owner.beta.deployments.list({ agent_id: fixtures.agentId, status: 'active' });

  assert.ok(listed.data.some((entry) => entry.id === created.id));
  assert.equal(JSON.stringify(listed.data).includes(fixtures.canaryToken), false);

  const invalidCombo = await fetch(new URL('/v1/deployments?status=active&include_archived=true', fixtures.origin), {
    method: HttpMethod.Get,
    headers: {
      [HttpHeader.ApiKey]: fixtures.ownerToken,
      [HttpHeader.AnthropicVersion]: '2026-10-21',
      [HttpHeader.AnthropicBeta]: 'managed-agents-2026-04-01',
    },
  });

  assert.equal(invalidCombo.status, HttpStatusCode.BadRequest);
  assert.partialDeepStrictEqual(await invalidCombo.json(), { type: 'error', error: { type: 'invalid_request_error' } });

  const revisedAgent = await fixtures.owner.beta.agents.update(fixtures.agentId, {
    version: fixtures.agentVersion,
    description: `revised-${fixtures.marker}`,
  });

  assert.equal(revisedAgent.version, EXPECTED_AGENT_VERSION_UPDATED);

  const updated = await fixtures.owner.beta.deployments.update(created.id, {
    agent: fixtures.agentId,
    metadata: { keep: 'yes', drop: null },
    description: 'updated',
  });

  assert.deepEqual(updated.agent, { type: 'agent', id: fixtures.agentId, version: EXPECTED_AGENT_VERSION_UPDATED });
  assert.equal(updated.description, 'updated');
  assert.deepEqual(updated.metadata, { keep: 'yes' });
  assert.deepEqual(updated.resources, created.resources);
  assert.ok(updated.schedule !== null);
  assert.equal(updated.schedule.expression, CRON_EXPRESSION);
  assert.equal(updated.schedule.timezone, CRON_TIMEZONE);
  assert.equal(JSON.stringify(updated).includes(fixtures.canaryToken), false);

  return updated;
}

async function verifyPauseAndManualRun(fixtures: DeploymentFixtures, deploymentId: string): Promise<string> {
  const paused = await fixtures.owner.beta.deployments.pause(deploymentId);

  assert.equal(paused.status, 'paused');
  assert.deepEqual(paused.paused_reason, { type: 'manual' });
  assert.equal(paused.schedule?.upcoming_runs_at?.length, UPCOMING_RUNS_EXPECTED);

  const manualRun = await fixtures.owner.beta.deployments.run(deploymentId);

  assert.match(manualRun.id, /^drun_/u);
  assert.equal(manualRun.type, 'deployment_run');
  assert.equal(manualRun.deployment_id, deploymentId);
  assert.deepEqual(manualRun.trigger_context, { type: 'manual' });
  assert.ok(manualRun.session_id !== null);
  assert.match(manualRun.session_id, /^sesn_/u);
  assert.equal(manualRun.error, null);
  assert.deepEqual(manualRun.agent, { type: 'agent', id: fixtures.agentId, version: EXPECTED_AGENT_VERSION_UPDATED });

  const afterManual = await fixtures.owner.beta.deployments.retrieve(deploymentId);

  assert.equal(afterManual.schedule?.last_run_at, null);

  const linkedSessions = await fixtures.owner.beta.sessions.list({ deployment_id: deploymentId });
  const manualSession = linkedSessions.data.find((entry) => entry.id === manualRun.session_id);

  assert.ok(manualSession !== undefined);
  assert.equal(manualSession.deployment_id, deploymentId);
  assert.equal(JSON.stringify(manualSession).includes(fixtures.canaryToken), false);

  const retrievedRun = await fixtures.owner.beta.deploymentRuns.retrieve(manualRun.id);

  assert.deepEqual(retrievedRun, manualRun);

  const nonexistentRuns = await fixtures.owner.beta.deploymentRuns.list({ deployment_id: 'depl_nonexistent000000' });

  assert.deepEqual(nonexistentRuns.data, []);

  return manualRun.id;
}

type ScheduledRunsInput = {
  readonly name: string;
  readonly owner: Anthropic;
  readonly deployment: BetaManagedAgentsDeployment;
  readonly filter: Pick<DeploymentRunListParams, 'trigger_type' | 'has_error'>;
};

async function scheduledRuns({ name, owner, deployment, filter }: ScheduledRunsInput) {
  const next = deployment.schedule?.upcoming_runs_at?.[0];

  assert.ok(next !== undefined);

  // The scheduler cannot deliver before the advertised tick plus the minimum jitter.
  const delayMs = Math.max(0, Date.parse(next) + MINIMUM_SCHEDULE_JITTER_MS - Date.now());

  assert.ok(delayMs < SCHEDULE_TICK_TIMEOUT_MS, 'Expected an upcoming minute tick');
  await setTimeout(delayMs);

  return await waitFor({
    name,
    timeoutMs: SCHEDULE_TICK_TIMEOUT_MS - delayMs,
    read: () => owner.beta.deploymentRuns.list({ deployment_id: deployment.id, ...filter }),
    accept: (page) => page.data.length > 0,
  });
}

async function verifyScheduledTickAndAutoPause(
  fixtures: DeploymentFixtures,
  deploymentId: string,
): Promise<{ readonly scheduledRunId: string; readonly failedRunId: string; readonly lastRunAt: string }> {
  const unpaused = await fixtures.owner.beta.deployments.unpause(deploymentId);

  assert.equal(unpaused.status, 'active');
  assert.equal(unpaused.paused_reason, null);

  const frequent = await fixtures.owner.beta.deployments.update(deploymentId, {
    schedule: { type: 'cron', expression: EVERY_MINUTE_CRON, timezone: 'UTC' },
  });

  assert.equal(frequent.schedule?.expression, EVERY_MINUTE_CRON);

  const scheduledPage = await scheduledRuns({
    name: 'scheduled deployment run to fire on celld cron tick',
    owner: fixtures.owner,
    deployment: frequent,
    filter: { trigger_type: 'schedule' },
  });

  assert.equal(scheduledPage.data.length, 1);

  const [scheduledRun] = scheduledPage.data;

  assert.ok(scheduledRun !== undefined);
  assert.match(scheduledRun.id, /^drun_/u);
  assert.equal(scheduledRun.deployment_id, deploymentId);
  assert.equal(scheduledRun.trigger_context.type, 'schedule');
  assert.ok(
    Date.parse(scheduledRun.created_at) >=
      Date.parse(scheduledRun.trigger_context.scheduled_at) + MINIMUM_SCHEDULE_JITTER_MS,
  );
  assert.ok(scheduledRun.session_id !== null && scheduledRun.session_id.startsWith('sesn_'));
  assert.equal(scheduledRun.error, null);
  assert.deepEqual(scheduledRun.agent, {
    type: 'agent',
    id: fixtures.agentId,
    version: EXPECTED_AGENT_VERSION_UPDATED,
  });

  const afterScheduled = await fixtures.owner.beta.deployments.retrieve(deploymentId);
  const lastRunAt = afterScheduled.schedule?.last_run_at;

  assert.ok(typeof lastRunAt === 'string' && lastRunAt.length > 0);

  const scheduledSessionId = scheduledRun.session_id;
  const scheduledSession = await fixtures.owner.beta.sessions.retrieve(scheduledSessionId);

  assert.equal(scheduledSession.deployment_id, deploymentId);

  const initialEvents = await waitFor({
    name: 'scheduled deployment session to record initial user.message event',
    timeoutMs: SESSION_EVENTS_TIMEOUT_MS,
    read: () => fixtures.owner.beta.sessions.events.list(scheduledSessionId, { types: ['user.message'] }),
    accept: (page) =>
      page.data.some(
        (event) =>
          event.type === 'user.message' &&
          event.content.some((block) => block.type === 'text' && block.text === fixtures.promptText),
      ),
  });

  assert.ok(initialEvents.data.length > 0);

  await fixtures.owner.beta.agents.archive(fixtures.childAgentId);

  await assert.rejects(
    fixtures.owner.beta.sessions.create({ agent: fixtures.agentId, environment_id: fixtures.environmentId }),
    { status: HttpStatusCode.BadRequest },
  );

  const failedPage = await scheduledRuns({
    name: 'scheduled deployment run to record agent_archived_error and auto-pause',
    owner: fixtures.owner,
    deployment: afterScheduled,
    filter: { has_error: true },
  });

  const [failedRun] = failedPage.data;

  assert.ok(failedRun !== undefined);
  assert.equal(failedRun.deployment_id, deploymentId);
  assert.equal(failedRun.trigger_context.type, 'schedule');
  assert.equal(failedRun.session_id, null);
  assert.equal(failedRun.error?.type, 'agent_archived_error');

  assert.equal(JSON.stringify(failedRun.error).includes(fixtures.canaryToken), false);

  const autoPaused = await fixtures.owner.beta.deployments.retrieve(deploymentId);

  assert.equal(autoPaused.status, 'paused');
  assert.equal(autoPaused.schedule?.last_run_at, lastRunAt);
  assert.deepEqual(autoPaused.paused_reason, { type: 'error', error: { type: 'agent_archived_error' } });

  return { scheduledRunId: scheduledRun.id, failedRunId: failedRun.id, lastRunAt };
}

type ArchiveVerification = {
  readonly deploymentId: string;
  readonly expectedRunIds: ReadonlyArray<string>;
  readonly savedLastRunAt: string;
};

function isArchivedMutationRejected(cause: unknown): boolean {
  return isExpectedStatus(cause, [HttpStatusCode.Conflict, HttpStatusCode.BadRequest]);
}

async function verifyArchiveAndHistory(fixtures: DeploymentFixtures, target: ArchiveVerification): Promise<void> {
  const { deploymentId, expectedRunIds, savedLastRunAt } = target;

  await fixtures.owner.beta.agents.archive(fixtures.agentId);

  const archived = await fixtures.owner.beta.deployments.retrieve(deploymentId);

  assert.ok(archived.archived_at !== null);
  assert.equal(archived.status, 'active');
  assert.equal(archived.paused_reason, null);
  assert.ok(archived.schedule !== null);
  assert.deepEqual(archived.schedule.upcoming_runs_at, []);
  assert.equal(archived.schedule.last_run_at, savedLastRunAt);

  await assert.rejects(
    fixtures.owner.beta.deployments.update(deploymentId, { description: 'mutating archived' }),
    isArchivedMutationRejected,
  );
  await assert.rejects(fixtures.owner.beta.deployments.pause(deploymentId), isArchivedMutationRejected);
  await assert.rejects(fixtures.owner.beta.deployments.unpause(deploymentId), isArchivedMutationRejected);
  await assert.rejects(fixtures.owner.beta.deployments.run(deploymentId), isArchivedMutationRejected);

  const historicalRuns = await fixtures.owner.beta.deploymentRuns.list({ deployment_id: deploymentId });

  assert.equal(historicalRuns.data.length, EXPECTED_TOTAL_RUNS);

  for (const runId of expectedRunIds) {
    assert.ok(historicalRuns.data.some((run) => run.id === runId));
  }

  const excludingArchived = await fixtures.owner.beta.deployments.list({ include_archived: false });

  assert.equal(
    excludingArchived.data.some((entry) => entry.id === deploymentId),
    false,
  );

  const includingArchived = await fixtures.owner.beta.deployments.list({ include_archived: true });

  assert.ok(includingArchived.data.some((entry) => entry.id === deploymentId));
}

export async function managedDeploymentsScheduleAndRun({ stack }: ScenarioInput): Promise<void> {
  const { github, model } = requireFixtures(stack);
  const marker = randomUUID();
  const promptText = `deployment-prompt-${marker}`;
  const canaryToken = `ghp_deployment_canary_${randomUUID().replaceAll('-', '')}`;
  const account = await createAccount({ stack, login: github.users.owner.login });
  const outsider = await createAccount({ stack, login: github.users.member.login });
  const owner = createSdkClient(stack.origin, account.token);
  const other = createSdkClient(stack.origin, outsider.token);

  model.configure({
    marker: promptText,
    replies: [{ text: `manual-ok-${marker}` }, { text: `scheduled-ok-${marker}` }],
  });

  const policy = { allowedHostnames: [GIT_HOST], allowedPushRefs: ['refs/heads/agent/'] };

  await stack.restart({ environment: { MECHANE_MANAGED_GIT: JSON.stringify(policy) } });

  try {
    const environment = await owner.beta.environments.create({ name: marker, config: { type: 'self_hosted' } });

    const child = await owner.beta.agents.create({ name: `child-${marker}`, model: 'claude-haiku-5-5' });

    const agent = await owner.beta.agents.create({
      name: marker,
      model: 'claude-haiku-5-5',
      multiagent: { type: 'coordinator', agents: [{ type: 'agent', id: child.id, version: child.version }] },
    });

    const vault = await owner.beta.vaults.create({ display_name: marker });

    const memoryStore = await owner.beta.memoryStores.create({
      name: `Deployment notes ${marker}`,
      description: 'Scheduled deployment memory',
    });

    const uploadedFile = await owner.beta.files.upload({
      file: await toFile(Buffer.from(`brief-${marker}\n`, 'utf8'), 'brief.txt', { type: MediaType.PlainText }),
    });

    const fixtures: DeploymentFixtures = {
      owner,
      other,
      ownerToken: account.token,
      origin: stack.origin,
      marker,
      promptText,
      canaryToken,
      agentId: agent.id,
      agentVersion: agent.version,
      childAgentId: child.id,
      environmentId: environment.id,
      vaultId: vault.id,
      memoryStoreId: memoryStore.id,
      fileId: uploadedFile.id,
    };

    try {
      const created = await createAndVerifyDeployment(fixtures);

      await verifyReadListAndUpdate(fixtures, created);

      const manualRunId = await verifyPauseAndManualRun(fixtures, created.id);

      // Independent agents can share a cron tick. Both must finish before we tear down their environment.
      const [delivery, migration] = await Promise.allSettled([
        verifyScheduledTickAndAutoPause(fixtures, created.id),
        runMigration({ client: owner, model: 'claude-haiku-5-5', environmentId: environment.id }),
      ]);

      if (delivery.status === 'rejected') {
        throw delivery.reason;
      }

      if (migration.status === 'rejected') {
        throw migration.reason;
      }

      const { scheduledRunId, failedRunId, lastRunAt } = delivery.value;

      await verifyArchiveAndHistory(fixtures, {
        deploymentId: created.id,
        expectedRunIds: [manualRunId, scheduledRunId, failedRunId],
        savedLastRunAt: lastRunAt,
      });
    } finally {
      await owner.beta.files.delete(uploadedFile.id).catch(() => undefined);
      await owner.beta.memoryStores.delete(memoryStore.id).catch(() => undefined);
      await owner.beta.vaults.archive(vault.id).catch(() => undefined);
      await owner.beta.environments.archive(environment.id).catch(() => undefined);
    }
  } finally {
    await stack.restart({ environment: { MECHANE_MANAGED_GIT: '{}' } });
  }
}
