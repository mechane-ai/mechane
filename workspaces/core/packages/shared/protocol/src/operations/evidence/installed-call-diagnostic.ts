import { ManagedThreadId, wireStruct } from '@mechane/records';
import { Schema } from 'effect';
import { WireTime } from '../../schemas.ts';

const Missing = { None: 'none', Unknown: 'unknown' } as const;
const Thread = { Primary: 'primary', Delegated: 'delegated' } as const;
const Kind = { ...Missing, Worker: 'worker', Custom: 'custom', Mcp: 'mcp' } as const;
const Stage = { ...Missing, Held: 'held', Approval: 'approval', Result: 'result', Complete: 'complete' } as const;
const Exposure = { ...Missing, Exposed: 'exposed', Unexposed: 'unexposed' } as const;
const Outcome = { ...Missing, Recorded: 'recorded', Saved: 'saved' } as const;

export const InstalledCallDiagnostic = wireStruct({
  fields: {
    thread: Schema.Enum(Thread),
    threadId: Schema.OptionFromNullOr(ManagedThreadId),
    kind: Schema.Enum(Kind),
    stage: Schema.Enum(Stage),
    requestedAt: Schema.OptionFromNullOr(WireTime),
    exposure: Schema.Enum(Exposure),
    hasStartedDispatch: Schema.OptionFromNullOr(Schema.Boolean),
    outcome: Schema.Enum(Outcome),
    needsComputer: Schema.OptionFromNullOr(Schema.Boolean),
  },
});

export type InstalledCallDiagnostic = typeof InstalledCallDiagnostic.Type;
