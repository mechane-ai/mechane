import { InstalledCallDiagnostic } from '@mechane/protocol';
import { Schema } from 'effect';
import { ManagedSessionReference } from './protocol.ts';

export const CallInspection = Schema.Struct({
  ...ManagedSessionReference.fields,
  leaseId: Schema.NullOr(Schema.NonEmptyString),
});

export type CallInspection = typeof CallInspection.Type;

// The server joins the tool identity to a saved result before encoding the owner report.
export const CallSnapshot = Schema.toEncoded(
  Schema.Struct({ ...InstalledCallDiagnostic.to.fields, toolUseId: Schema.NullOr(Schema.NonEmptyString) }),
);

export type CallSnapshot = typeof CallSnapshot.Type;

export function unknownCall({ thread, threadId }: Pick<CallSnapshot, 'thread' | 'threadId'>): CallSnapshot {
  return {
    thread,
    threadId,
    kind: 'unknown',
    stage: 'unknown',
    requestedAt: null,
    exposure: 'unknown',
    hasStartedDispatch: null,
    outcome: 'unknown',
    needsComputer: null,
    toolUseId: null,
  };
}
