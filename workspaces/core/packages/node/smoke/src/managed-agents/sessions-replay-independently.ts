import { Stream } from '@anthropic-ai/sdk/core/streaming';
import type { ServerSentEvent } from '@anthropic-ai/sdk/core/streaming';
import type { BetaManagedAgentsUserMessageEventParams } from '@anthropic-ai/sdk/resources/beta/sessions/events';
import { HttpHeader, HttpStatusCode, MediaType } from '@mechane/records';
import { createManagedContext, requireFixtures, waitFor } from '@mechane/testing';
import type { ScenarioInput } from '@mechane/testing';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

type ReadThroughUpdateInput = { readonly stream: AsyncIterator<ServerSentEvent> };
type CollectInput<T> = { readonly items: AsyncIterable<T> };

export async function sessionsReplayIndependently({ stack }: ScenarioInput): Promise<void> {
  const { model } = requireFixtures(stack);
  const marker = randomUUID();
  const firstPrompt = `hold ${marker}`;
  const otherPrompt = `reply ${marker}`;
  const document = Buffer.from(`%PDF-1.7\n% ${marker}\n%%EOF`).toString('base64');
  const otherReply = `only-session-two-${marker}`;

  model.configure({ marker: firstPrompt, replies: [{ text: firstPrompt, isHeld: true }] });
  model.configure({ marker: otherPrompt, replies: [{ text: otherReply }] });

  const { client, agent, environment, session: first } = await createManagedContext({ stack, name: marker });
  const { sessions } = client.beta;
  const { events } = sessions;
  const other = await sessions.create({ agent: agent.id, environment_id: environment.id });

  assert.notEqual(first.id, other.id);

  const stop = new AbortController();
  const firstInput = await events.send(first.id, {
    events: [{ type: 'user.message', content: [{ type: 'text', text: firstPrompt }] }],
  });

  try {
    await model.waitForCall({ marker: firstPrompt, index: 0 });

    const reference = `reference-${marker}`;
    const url = new URL(reference, 'https://example.invalid/').href;

    const content: BetaManagedAgentsUserMessageEventParams['content'] = [
      { type: 'text', text: otherPrompt },
      { type: 'document', source: { type: 'base64', media_type: MediaType.Pdf, data: document } },
      { type: 'document', source: { type: 'url', url } },
      { type: 'image', source: { type: 'url', url } },
      { type: 'image', source: { type: 'file', file_id: reference } },
    ];

    await assert.rejects(
      events.send(other.id, {
        events: [
          { type: 'user.message', content: [{ type: 'document', source: { type: 'file', file_id: reference } }] },
        ],
      }),
      { status: HttpStatusCode.BadRequest },
    );

    const receipt = await events.send(other.id, { events: [{ type: 'user.message', content }] });
    const input = receipt.data?.[0];

    assert.ok(input !== undefined);
    assert.equal(model.readCalls({ marker: otherPrompt }).length, 0);
    await events.send(first.id, { events: [{ type: 'user.interrupt' }] });
    model.release({ marker: firstPrompt, index: 0 });
    const reply = await waitFor({
      name: 'the second session’s answer after interrupting the first',
      read: async () => {
        const answers = await events.list(other.id, { types: ['agent.message'] });

        return answers.data.find(
          (event) =>
            event.type === 'agent.message' &&
            event.content.some((block) => block.type === 'text' && block.text === otherReply),
        );
      },
      accept: (answer) => answer !== undefined,
    });

    assert.ok(reply !== undefined);
    await stack.restart();

    const history = await collect({ items: events.list(other.id, { limit: 1 }) });

    assert.equal(new Set(history.map((event) => event.id)).size, history.length);
    assert.ok(history.some((event) => event.id === reply.id));

    const inputs = history.filter((event) => event.type === 'user.message');

    assert.equal(inputs.length, 1);
    assert.partialDeepStrictEqual(inputs, [{ type: 'user.message', id: input.id, content }]);
    assert.ok(!JSON.stringify(history).includes(firstPrompt));

    const interrupted = await collect({ items: events.list(first.id, { limit: 1 }) });

    assert.ok(interrupted.some((event) => event.type === 'user.interrupt'));
    assert.ok(!JSON.stringify(interrupted).includes(otherReply));

    const modelCall = model.readCalls({ marker: otherPrompt })[0];

    assert.ok(modelCall !== undefined);

    const wire = JSON.stringify(modelCall.body);

    assert.ok(!wire.includes(firstPrompt));
    assert.ok(!wire.includes(reference));
    assert.partialDeepStrictEqual(modelCall.body, {
      messages: [
        { role: 'user', content: [{ type: 'file', file: { file_data: `data:${MediaType.Pdf};base64,${document}` } }] },
      ],
    });

    const archived = await sessions.archive(first.id);

    assert.equal(archived.status, 'terminated');

    const response = await events
      .stream(other.id, {}, { headers: { [HttpHeader.LastEventId]: input.id }, signal: stop.signal })
      .asResponse();

    assert.equal(response.status, HttpStatusCode.Ok);
    assert.equal(response.headers.get(HttpHeader.XAccelBuffering), 'no');

    // A new update marks the end of the replay, even if the server skipped the saved reply.
    const stream = Stream.rawEvents(response);
    const changed = await sessions.update(other.id, { title: marker, agent: { tools: [] } });
    const replay = await readThroughUpdate({ stream });
    const lines = replay.flatMap((frame) => frame.raw);
    const replies = replay.filter((frame) => frame.event === 'agent.message');

    assert.equal(changed.title, marker);
    assert.ok(lines.includes('retry: 3000'));
    assert.ok(!lines.includes(`id: ${input.id}`));
    assert.equal(replies.length, 1, 'The resumed stream must contain the saved reply exactly once');
    assert.ok(replies[0]?.raw.includes(`id: ${reply.id}`));

    const edits = await events.list(other.id, { types: ['session.updated'] });

    assert.equal(edits.data.length, 1);
    assert.partialDeepStrictEqual(edits.data[0], { type: 'session.updated', title: marker, agent: { tools: [] } });

    const deleted = await sessions.delete(other.id);
    const terminal = await collect({ items: stream });

    assert.equal(deleted.type, 'session_deleted');
    assert.equal(terminal.at(-1)?.event, 'session.deleted');
    await assert.rejects(events.list(other.id), { status: HttpStatusCode.NotFound });

    const surviving = await events.list(first.id, { types: ['user.message'] });
    const survivingId = firstInput.data?.[0]?.id;

    assert.ok(survivingId !== undefined);
    assert.ok(surviving.data.some((event) => event.id === survivingId));
  } finally {
    stop.abort();
    model.release({ marker: firstPrompt, index: 0 });
  }
}

async function readThroughUpdate({ stream }: ReadThroughUpdateInput) {
  const frames: Array<ServerSentEvent> = [];

  while (frames.at(-1)?.event !== 'session.updated') {
    const frame = await stream.next();

    assert.ok(!frame.done, 'The stream ended before the live update');
    frames.push(frame.value);
  }

  return frames;
}

async function collect<T>({ items }: CollectInput<T>) {
  const values = [];

  for await (const item of items) {
    values.push(item);
  }

  return values;
}
