import type Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

type Destination = { readonly client: Anthropic; readonly environmentId: string; readonly model: string };

const EXPECTED_SESSION_COUNT = 3;
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 150_000;

async function observe<T>(description: string, read: () => Promise<T | undefined>): Promise<T> {
  const deadlineMs = performance.now() + POLL_TIMEOUT_MS;

  do {
    const result = await read();

    if (result !== undefined) {
      return result;
    }

    await setTimeout(POLL_INTERVAL_MS);
  } while (performance.now() < deadlineMs);

  throw new Error(`Timed out waiting for ${description}`);
}

async function checkTurn(client: Anthropic, sessionId: string, prompt: string): Promise<void> {
  await observe('the message, its text reply and the end of that turn', async () => {
    const history = await client.beta.sessions.events.list(sessionId, {
      order: 'asc',
      types: ['user.message', 'agent.message', 'session.status_idle'],
    });

    const sent = history.data.findIndex(
      (event) =>
        event.type === 'user.message' && event.content.some((part) => part.type === 'text' && part.text === prompt),
    );

    if (sent === -1) {
      return;
    }

    const turn = history.data.slice(sent + 1);
    const reply = turn.findIndex(
      (event) =>
        event.type === 'agent.message' && event.content.some((part) => part.type === 'text' && part.text.trim() !== ''),
    );

    // A text reply can be visible while the session still rejects archival.
    return turn.find((event, index) => reply >= 0 && index > reply && event.type === 'session.status_idle');
  });
}

async function withCleanup(work: () => Promise<void>, cleanup: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (cause) {
    try {
      await cleanup();
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], 'Migration and cleanup both failed', { cause: cleanupError });
    }

    throw cause;
  }

  await cleanup();
}

async function archiveSessions(client: Anthropic, agentId: string): Promise<void> {
  const ids: Array<string> = [];

  for await (const session of client.beta.sessions.list({ agent_id: agentId })) {
    assert.equal(session.agent.id, agentId);

    if (session.archived_at === null) {
      ids.push(session.id);
    }
  }

  const archived = await Promise.allSettled(ids.map((id) => client.beta.sessions.archive(id)));
  const failures = archived.filter((result) => result.status === 'rejected').map((result): unknown => result.reason);

  if (failures.length > 0) {
    throw new AggregateError(failures, 'Could not archive migration sessions', { cause: failures[0] });
  }
}

type MigrationResult = {
  readonly hasSessionReply: boolean;
  readonly hasScheduledSession: boolean;
  readonly canRunWhilePaused: boolean;
  readonly hasDistinctSessions: boolean;
  readonly isDeploymentArchived: boolean;
};

export async function runMigration({ client, model, environmentId }: Destination): Promise<MigrationResult> {
  const { agents, sessions, deployments, deploymentRuns } = client.beta;
  const name = `migration-${randomUUID()}`;
  const prompt = `Reply with the word ready for ${name}.`;
  const message = { type: 'user.message' as const, content: [{ type: 'text' as const, text: prompt }] };
  const agent = await agents.create({ name, model });

  await withCleanup(
    async () => {
      const direct = await sessions.create({ agent: agent.id, environment_id: environmentId });

      await sessions.events.send(direct.id, { events: [message] });
      await checkTurn(client, direct.id, prompt);

      const deployment = await deployments.create({
        name,
        agent: { type: 'agent', id: agent.id, version: agent.version },
        environment_id: environmentId,
        initial_events: [message],
        schedule: { type: 'cron', expression: '* * * * *', timezone: 'UTC' },
      });

      await withCleanup(
        async () => {
          const next = deployment.schedule?.upcoming_runs_at?.[0];

          const scheduled = await observe('the first scheduled run', async () => {
            if (next !== undefined && Date.now() < Date.parse(next)) {
              return;
            }

            const page = await deploymentRuns.list({ deployment_id: deployment.id });

            return page.data.find((run) => run.trigger_context.type === 'schedule');
          });

          assert.equal(scheduled.error, null);
          assert.ok(scheduled.session_id !== null);

          const paused = await deployments.pause(deployment.id);

          assert.equal(paused.status, 'paused');
          await checkTurn(client, scheduled.session_id, prompt);

          const manual = await deployments.run(deployment.id);

          assert.equal(manual.trigger_context.type, 'manual');
          assert.equal(manual.error, null);
          assert.ok(manual.session_id !== null);
          assert.equal(new Set([direct.id, scheduled.session_id, manual.session_id]).size, EXPECTED_SESSION_COUNT);
          await checkTurn(client, manual.session_id, prompt);

          await archiveSessions(client, agent.id);
          await agents.archive(agent.id);

          const archived = await deployments.retrieve(deployment.id);

          assert.ok(archived.archived_at !== null);

          const failures = await deploymentRuns.list({ deployment_id: deployment.id, has_error: true });

          assert.equal(failures.data.length, 0);
        },
        async () => {
          const current = await deployments.retrieve(deployment.id);

          if (current.archived_at === null) {
            await deployments.archive(deployment.id);
          }
        },
      );
    },
    async () => {
      const current = await agents.retrieve(agent.id);

      if (current.archived_at === null) {
        await withCleanup(
          () => archiveSessions(client, agent.id),
          async () => {
            await agents.archive(agent.id);
          },
        );
      }
    },
  );

  return {
    hasSessionReply: true,
    hasScheduledSession: true,
    canRunWhilePaused: true,
    hasDistinctSessions: true,
    isDeploymentArchived: true,
  };
}
