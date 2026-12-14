import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { DateTime, Effect } from 'effect';
import { readWakeReviewHandle } from '../../settings/read-wake-review-handle.ts';
import { loadReviewProfile } from '../../settings/wake-review-profile.ts';

export const runWakeReview = Effect.fn('runWakeReview')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'session wake-review'>): Effect.fn.Return<CommandResult<'session wake-review'>, RunFailure> {
  const { configurationRoot } = credentials;
  const { sessionId, requestId, reviewFile } = input;
  const profile = yield* loadReviewProfile({ configurationRoot, origin, sessionId, selectedWorkspaceId, reviewFile });
  const { workspaceId, credential } = profile;

  const review = yield* call({
    name: 'getReviewClientRequest',
    input: { workspaceId, sessionId, requestId },
    credential,
  });

  const expiresAt = DateTime.formatIso(review.expiresAt);

  const lines = [`Wake request ${requestId} for session ${sessionId} in workspace ${workspaceId}`];

  if (review.renewGrantId !== undefined) {
    lines.push(`Renew grant ${review.renewGrantId} and invalidate the current credential immediately`);
  }

  return {
    lines: [
      ...lines,
      `Agent ${review.agentId} · ${review.grantDays} days · ${review.status} · respond by ${expiresAt}`,
    ],
    result: { request: review, workspaceId, sessionId, origin: origin.origin },
  };
});

export const runWakeDecide = Effect.fn('runWakeDecide')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'session wake-decide'>): Effect.fn.Return<CommandResult<'session wake-decide'>, RunFailure> {
  const { configurationRoot } = credentials;
  const { sessionId, requestId, reviewFile, decision } = input;
  const profile = yield* loadReviewProfile({ configurationRoot, origin, sessionId, selectedWorkspaceId, reviewFile });
  const { workspaceId, credential } = profile;
  const reviewHandle = yield* readWakeReviewHandle();

  const result = yield* call({
    name: 'decideReviewClientRequest',
    input: { workspaceId, sessionId, requestId, reviewHandle, decision },
    credential,
  });

  return { lines: [`Wake request ${requestId} is ${result.status}`], result };
});
