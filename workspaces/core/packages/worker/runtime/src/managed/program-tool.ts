import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineTool } from '@earendil-works/pi-durable';
import type { Harness, ToolRegistration } from '@earendil-works/pi-durable';
import type { ControlStore } from '@mechane/control-store';
import type { WithControl } from '../actor/types.ts';
import { requireActiveTurn } from './active-turn.ts';
import type { ExclusiveEffect } from './execution-gate.ts';
import { waitForNativeDispatch } from './native-dispatch.ts';
import type { DispatchControl } from './native-dispatch.ts';
import type { ManagedAgentScope } from './protocol.ts';
import { inputKey, sessionState, ThreadInputs } from './scheduler.ts';

type Session = Awaited<ReturnType<typeof sessionState>>;
type Records = ControlStore['managed']['programs'];
type Author = ManagedAgentScope & {
  readonly sessionId: string;
  readonly principalId: string;
  readonly withPrograms: <T>(operation: (records: Records) => Promise<T>) => Promise<T>;
};

type RunInput = { readonly input: unknown; readonly signal: AbortSignal };

type ProgramTool = Pick<ToolRegistration, 'name' | 'description' | 'parameters'> & {
  readonly run: (request: RunInput) => Promise<{ readonly text: string; readonly isError: boolean }>;
};

export type ProgramAuthor = (author: Author) => Promise<ProgramTool | null>;

type Owner = Pick<DispatchControl, 'withDispatchAdmission'> & {
  readonly scope: ManagedAgentScope;
  readonly harness: Harness;
  readonly withControl: WithControl;
  readonly authorProgram: ProgramAuthor;
  readonly exclusive: ExclusiveEffect;
  readonly wake: () => void;
};

type DirectMessageInput = { readonly harness: Harness; readonly state: Session };

async function directMessage({ harness, state }: DirectMessageInput) {
  if (state.activeEvent !== null) {
    return { eventId: state.activeEvent, senderId: state.activeSenderId };
  }

  if (state.pendingHead < state.pendingTail) {
    const key = inputKey(state.id, state.pendingHead);

    return await harness.snapshot(ThreadInputs, key, BACKGROUND_CONTEXT);
  }

  return null;
}

type PrepareProgramToolInput = { readonly owner: Owner; readonly state: Session };

export function isAuthorSession(state: Session) {
  const isPrimary = state.id === state.publicSessionId && state.coordinator === '';

  return isPrimary && state.tools === '[]' && state.mcpServers === '[]';
}

export async function prepareProgramTool({ owner, state }: PrepareProgramToolInput) {
  if (!isAuthorSession(state)) {
    return null;
  }

  const { harness, withControl, scope } = owner;
  const message = await directMessage({ harness, state });

  if (message?.senderId == null) {
    return null;
  }

  const { eventId, senderId: principalId } = message;
  const sessionId = state.id;
  const tool = await owner.authorProgram({
    ...scope,
    sessionId,
    principalId,
    withPrograms: (operation) => withControl(({ managed }) => operation(managed.programs)),
  });

  if (tool === null) {
    return null;
  }

  return { eventId, registration: registerProgramTool({ owner, tool, sessionId, eventId, principalId }) };
}

type RegisterProgramToolInput = {
  readonly owner: Owner;
  readonly tool: ProgramTool;
  readonly sessionId: string;
  readonly eventId: string;
  readonly principalId: string;
};

function registerProgramTool({
  owner,
  tool,
  sessionId,
  eventId,
  principalId,
}: RegisterProgramToolInput): ToolRegistration {
  const { harness } = owner;
  const { run, ...spec } = tool;
  const call = { sessionId, kind: 'none' as const };
  return defineTool({
    ...spec,
    callers: ['model'],
    executionMode: 'sequential',
    replay: 'unsafe',
    execute: async (args, api, context) => {
      const { text, isError } = await waitForNativeDispatch({ ...owner, call, context }, async (signal) => {
        const admitted = await owner.withDispatchAdmission(() =>
          harness.commit(async (transaction) => {
            const current = await sessionState(transaction, sessionId);

            await requireActiveTurn({ transaction, state: current });
            signal.throwIfAborted();

            const isOwnerTurn = current.activeEvent === eventId && current.activeSenderId === principalId;

            const isCurrent =
              current.conversation === api.conversationId && current.pendingHead === current.pendingTail;

            return isOwnerTurn && isCurrent && isAuthorSession(current);
          }, context),
        );

        if (admitted === null) return null;
        if (!admitted) throw new Error('Review the current message before editing the program.');

        return await run({ input: args, signal });
      });

      return { isError, output: [{ type: 'text', text }] };
    },
  });
}
