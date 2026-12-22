import { Schema } from 'effect';
import { ModelRejection } from './model-error.ts';
import { ManagedWireObject } from './offers.ts';
import type { ModelOffer } from './offers.ts';
import { reserveAttempt } from './provider-receipts.ts';
import { modelRequestFingerprint } from './provider-request.ts';
import type { Attempt, ManagedExecution, ManagedRequest } from './provider-types.ts';

const tokensPerMillion = 1_000_000n;
const framingTokens = 2048;
const decodeBody = Schema.decodeUnknownSync(Schema.fromJsonString(ManagedWireObject));
const isPositiveInteger = Schema.is(Schema.Int.check(Schema.isGreaterThan(0)));

type Rates = NonNullable<ModelOffer['listPrice']>;
type Funding = { readonly body: string; readonly reservedMicros: number; readonly deadlineMs?: number };

function inputRate(rates: Rates): number {
  return Math.max(
    rates.inputMicrosPerMillionTokens,
    rates.cacheReadMicrosPerMillionTokens,
    rates.cacheWriteMicrosPerMillionTokens,
    rates.cacheWriteOneHourMicrosPerMillionTokens ?? 0,
  );
}

function roundedMicros(total: bigint): number {
  return Number((total + tokensPerMillion - 1n) / tokensPerMillion);
}

function fullReservation(offer: ModelOffer): number {
  const total =
    BigInt(offer.contextWindowTokens) * BigInt(inputRate(offer)) +
    BigInt(offer.maxOutputTokens) * BigInt(offer.outputMicrosPerMillionTokens);

  return roundedMicros(total);
}

function inputBound({ body, offer }: Pick<FundingInput, 'body' | 'offer'>): number {
  // Compressed attachments can expand independently of their byte length.
  if (/"type"\s*:\s*"(?:document|file|image|image_url)"/u.test(body)) {
    return offer.contextWindowTokens;
  }

  // Charge one token per UTF-8 byte of the entire text request plus the provider's tool framing.
  const bytes = new TextEncoder().encode(body).byteLength;

  return Math.min(offer.contextWindowTokens, bytes + framingTokens);
}

type FundingInput = {
  readonly owner: ManagedRequest;
  readonly execution: ManagedExecution;
  readonly offer: ModelOffer;
  readonly body: string;
};

async function pricedRequest({ owner, execution, offer, body }: FundingInput): Promise<Funding | null> {
  const scope = { workspaceId: owner.workspaceId, mechId: execution.runtimeMechId, sessionId: execution.sessionId };

  const budget = execution.isUnbudgeted
    ? null
    : await owner.withControl((store) => store.getSealedProviderBudget(scope));

  if (budget === null) {
    return { body, reservedMicros: fullReservation(offer) };
  }

  if (budget === 'refused' || !execution.hasMcpTools || offer.listPrice === undefined) {
    return null;
  }

  const request = decodeBody(body);
  const field = 'max_completion_tokens' in request ? 'max_completion_tokens' : 'max_tokens';
  const requested = request[field];

  if (!isPositiveInteger(requested) || ('max_tokens' in request && 'max_completion_tokens' in request)) {
    return null;
  }

  // One durable reservation must cover both daily allowance and the sealed session's list price.
  const inputTokens = inputBound({ body, offer });
  const input = BigInt(inputTokens) * BigInt(Math.max(inputRate(offer), inputRate(offer.listPrice)));
  const outputRate = BigInt(Math.max(offer.outputMicrosPerMillionTokens, offer.listPrice.outputMicrosPerMillionTokens));
  const available = BigInt(budget.remainingMicros) * tokensPerMillion - input;
  const affordable = outputRate === 0n ? requested : Number(available / outputRate);
  const output = Math.min(requested, offer.maxOutputTokens, affordable);

  if (available < 0n || output < 1) {
    return null;
  }

  return {
    body: JSON.stringify({ ...request, [field]: output }),
    reservedMicros: roundedMicros(input + BigInt(output) * outputRate),
    deadlineMs: Date.parse(budget.deadline),
  };
}

type ReservationInput = FundingInput & {
  readonly scope: Omit<Attempt, 'requestFingerprint'>;
  readonly verifyOwner: () => Promise<void>;
};

type FundedRequest = Funding & { readonly requestFingerprint: string };

export async function fundProviderRequest(input: ReservationInput): Promise<FundedRequest | string> {
  const funding = await pricedRequest(input);

  if (funding === null) {
    return ModelRejection.SealedRun;
  }

  const { offer, owner, execution, scope } = input;
  const requestFingerprint = modelRequestFingerprint(offer.id, funding.body);
  const identity = { ...scope, requestFingerprint };

  await input.verifyOwner();

  const refusal = await reserveAttempt({ owner, identity, execution, offer, reservedMicros: funding.reservedMicros });

  if (refusal !== undefined) {
    return providerRefusal({ reason: refusal, deadlineMs: funding.deadlineMs });
  }

  return { ...funding, requestFingerprint };
}

type ProviderRefusalInput = { readonly reason: string; readonly deadlineMs: number | undefined };

// Only ordinary session budgets can be raised to resume an unanswered input.
export function providerRefusal({ reason, deadlineMs }: ProviderRefusalInput): string {
  if (reason === 'session_budget' && deadlineMs !== undefined) {
    return ModelRejection.SealedRun;
  }

  return reason;
}

type ProviderSignalInput = {
  readonly signal: AbortSignal | null | undefined;
  readonly deadlineMs: number | undefined;
  readonly limitMs: number;
};

export function providerSignal({ signal, deadlineMs, limitMs }: ProviderSignalInput): AbortSignal {
  const remainingMs = deadlineMs === undefined ? limitMs : Math.max(0, deadlineMs - Date.now());
  const timeout = AbortSignal.timeout(Math.min(remainingMs, limitMs));

  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}
