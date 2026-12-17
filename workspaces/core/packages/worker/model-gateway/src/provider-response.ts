import type { AssistantMessage } from '@earendil-works/pi-ai';
import { isContextOverflow } from '@earendil-works/pi-ai/utils/overflow';
import { isRetryableAssistantError } from '@earendil-works/pi-ai/utils/retry';
import { Schema } from 'effect';
import { observeAnthropicGateway } from './anthropic-gateway.ts';
import { usageTransport } from './gateway.ts';
import type { RawUsage } from './gateway.ts';
import { readBoundedText } from './http.ts';
import { matchesGatewayModel } from './managed-offers.ts';
import { encodeModelRefusal, modelHttpFailure, ModelRejection, transientRejection } from './model-error.ts';
import type { ModelOffer } from './offers.ts';
import type { ManagedExecution } from './provider-types.ts';

type Observers = {
  readonly rejected: (reason: string) => void;
  readonly recordUsage: (usage: RawUsage) => void;
  readonly onViolation: (reason: string) => void;
};

export function safeFailureReason(
  refusal: string | undefined,
  error: AssistantMessage,
  contextWindowTokens: number,
): string {
  if (refusal !== undefined && transientRejection(refusal) && error.stopReason === 'error') {
    // Stream adapters can drop the status. Restore it for Pi's quota check only.
    const limited = { ...error, errorMessage: `429 ${error.errorMessage ?? ''}` };

    return isRetryableAssistantError(limited) ? refusal : ModelRejection.Credit;
  }

  if ((refusal === undefined || refusal === ModelRejection.Invalid) && isContextOverflow(error, contextWindowTokens)) {
    return ModelRejection.Overflow;
  }

  if (refusal !== undefined) {
    return refusal;
  }

  if (isRetryableAssistantError(error)) {
    return ModelRejection.Unavailable;
  }

  return 'The model provider rejected the request';
}

const hasFinishReason = Schema.is(
  Schema.Struct({ choices: Schema.NonEmptyArray(Schema.Struct({ finish_reason: Schema.NonEmptyString })) }),
);
const isUsageTrailer = Schema.is(Schema.Struct({ choices: Schema.Tuple([]) }));

function verifyReportedModel(chunk: unknown, id: string, isPreviouslyVerified: boolean): boolean {
  if (typeof chunk !== 'object' || chunk === null) {
    return false;
  }

  if ('model' in chunk && typeof chunk.model === 'string' && chunk.model.length > 0) {
    return matchesGatewayModel(id, chunk.model);
  }

  return isPreviouslyVerified;
}

function observeCompletions(response: Response, offer: ModelOffer, observers: Observers): Response {
  let isVerified = false;

  return usageTransport({
    response,
    rejected: observers.rejected,
    recordUsage: (usage, chunk) => {
      // An empty-choices trailer reports the full charge even if Pi cannot recover the answer.
      if (hasFinishReason(chunk) || isUsageTrailer(chunk)) {
        observers.recordUsage(usage);
      }
    },
    verifyChunk: (chunk) => {
      isVerified = verifyReportedModel(chunk, offer.id, isVerified);

      if (isVerified) {
        return;
      }

      const reason = 'The model gateway did not serve the selected model';

      observers.onViolation(reason);
      throw new Error(reason);
    },
  });
}

export async function observeProviderResponse(
  response: Response,
  offer: ModelOffer,
  execution: ManagedExecution,
  observers: Observers,
): Promise<Response> {
  if (!response.ok) {
    const body = response.body === null ? '' : await readBoundedText(response, 65_536);
    const rejection = modelHttpFailure(response.status, body);

    if (rejection !== undefined) {
      observers.rejected(rejection);
    }

    return new Response(body || null, response);
  }

  if (offer.protocol === 'anthropic-messages') {
    return observeAnthropicGateway({
      response,
      modelId: offer.id,
      speed: execution.speed ?? 'standard',
      rejected: observers.rejected,
      recordRefusal: (details) => observers.onViolation(encodeModelRefusal(details)),
      recordUsage: observers.recordUsage,
      onViolation: observers.onViolation,
    });
  }

  return observeCompletions(response, offer, observers);
}
