import { OperationFailed } from '@mechane/client';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { ManagedId } from './managed-records.ts';

export class ManagedResourceMismatch extends Schema.TaggedError<ManagedResourceMismatch>()(
  'ManagedResourceMismatch',
  {},
) {}

export class ManagedSessionUnavailable extends Schema.TaggedError<ManagedSessionUnavailable>()(
  'ManagedSessionUnavailable',
  { agentId: ManagedId, sessionId: ManagedId },
) {}

export function managedStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || Schema.is(OperationFailed)(error)) {
    return undefined;
  }

  return 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

const unavailableStatus: ReadonlySet<number | undefined> = new Set([HttpStatusCode.NotFound, HttpStatusCode.Forbidden]);

const validationStatus: ReadonlySet<number | undefined> = new Set([
  HttpStatusCode.BadRequest,
  HttpStatusCode.UnprocessableEntity,
]);

const ManagedApiMessage = Schema.Struct({ apiMessage: Schema.String });

const ManagedErrorEnvelope = Schema.Struct({
  error: Schema.Struct({ error: Schema.Struct({ message: Schema.String }) }),
});

export function managedValidationMessage(error: unknown): string | undefined {
  if (!validationStatus.has(managedStatus(error))) {
    return undefined;
  }

  if (Schema.is(ManagedApiMessage)(error)) {
    const trimmed = error.apiMessage.trim();

    if (trimmed.length > 0) {
      return trimmed;
    }
  }

  if (Schema.is(ManagedErrorEnvelope)(error)) {
    const trimmed = error.error.error.message.trim();

    if (trimmed.length > 0) {
      return trimmed;
    }
  }

  return undefined;
}

export function isManagedResourceDenied(error: unknown): boolean {
  return unavailableStatus.has(managedStatus(error));
}
