import { InterruptedCommit, isInterruptedStoreWrite } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';

export const ManagedRuntimeCode = { SessionMissing: 'session_missing' } as const;

const RuntimeFailure = Schema.Struct({
  status: Schema.Int,
  code: Schema.optionalKey(Schema.Literal(ManagedRuntimeCode.SessionMissing)),
});

type RuntimeFailureInput = typeof RuntimeFailure.Type & ({ readonly message: string } | { readonly reason: string });

export class ManagedRuntimeError extends Schema.TaggedError<ManagedRuntimeError>()('ManagedRuntimeError', {
  ...RuntimeFailure.fields,
  reason: Schema.String,
}) {
  constructor(input: RuntimeFailureInput) {
    if ('reason' in input) {
      super(input);
    } else {
      const { message, ...identity } = input;

      super({ ...identity, reason: message });
    }
  }

  override get message(): string {
    return this.reason;
  }
}

export const ManagedRuntimeFailureWire = Schema.TaggedStruct('ManagedRuntimeError', {
  ...RuntimeFailure.fields,
  message: Schema.String,
});

export function failManagedRequest(status: HttpStatusCode, reason: string): never {
  throw new ManagedRuntimeError({ status, reason });
}

export function decodeManagedInput<T>(schema: Schema.Codec<T, unknown>, input: unknown): T {
  const result = Schema.decodeUnknownResult(schema)(input);

  if (result._tag === 'Success') {
    return result.success;
  }

  return failManagedRequest(HttpStatusCode.BadRequest, 'Invalid managed agent operation input');
}

const ConnectionFailure = Schema.Struct({ code: Schema.Literals(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']) });
const hasRetryPolicy = Schema.is(Schema.Struct({ retryable: Schema.Boolean }));
const isConnectionFailure = Schema.is(Schema.Union([ConnectionFailure, Schema.Struct({ cause: ConnectionFailure })]));

export function isTransientRuntimeError(error: unknown, operation: 'request' | 'receipt'): boolean {
  if (error instanceof InterruptedCommit) {
    return operation === 'receipt';
  }

  if (hasRetryPolicy(error)) {
    return error.retryable;
  }

  return isConnectionFailure(error) || (operation === 'receipt' && isInterruptedStoreWrite(error));
}
