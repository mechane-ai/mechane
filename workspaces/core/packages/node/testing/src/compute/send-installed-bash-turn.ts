import { randomUUID } from 'node:crypto';
import { requireFixtures } from '../fixtures.ts';
import type { ManagedContext } from '../managed-context.ts';

type BashTurn = { readonly marker: string; readonly commands: ReadonlyArray<string>; readonly reply: string };

export async function sendInstalledBashTurn({ stack, client, session }: ManagedContext, input: BashTurn) {
  const { model } = requireFixtures(stack);
  const tools = input.commands.map((command) => ({ tools: [{ id: randomUUID(), name: 'bash', input: { command } }] }));

  model.configure({ marker: input.marker, replies: [...tools, { text: input.reply }] });

  return await client.beta.sessions.events.send(session.id, {
    events: [{ type: 'user.message', content: [{ type: 'text', text: input.marker }] }],
  });
}
