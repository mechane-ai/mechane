import { BYTES_PER_MEBIBYTE, ModelToolCallId, RecordId, SHA256_PATTERN } from '@mechane/records';
import { Equal, Schema } from 'effect';
import { ManagedWorkerAllocation, ManagedWorkerClaim } from './managed-work.ts';

export const INSTALLED_TOOL_CHECKPOINT = 'workspace/tool-checkpoint';
// An older delivery endpoint accepts a tool ID alone and would discard a conflicting saved result.
export const INSTALLED_TOOL_DELIVERY = 'workspace/tool-delivery-v2';
export const INSTALLED_TOOL_RECOVERY = 'workspace/tool-recovery-v2';
const MANAGED_EXECUTION_REQUEST_MEBIBYTES = 32;
export const MANAGED_EXECUTION_REQUEST_MAX_BYTES = MANAGED_EXECUTION_REQUEST_MEBIBYTES * BYTES_PER_MEBIBYTE;

const ToolResultType = { Standard: 'user.tool_result', Custom: 'user.custom_tool_result' } as const;
const ContentBlock = Schema.Record(Schema.String, Schema.Unknown);
const ContentBlocks = Schema.Array(ContentBlock);
const SuccessFlag = Schema.Literal(false);
const ToolResultFields = { content: ContentBlocks, is_error: Schema.optionalKey(SuccessFlag) } as const;

const standard = { type: Schema.Literal(ToolResultType.Standard), tool_use_id: ModelToolCallId } as const;
const custom = { type: Schema.Literal(ToolResultType.Custom), custom_tool_use_id: ModelToolCallId } as const;
const errorFlag = Schema.optionalKey(Schema.Boolean);

export const InstalledToolResult = Schema.Union([
  Schema.StructWithRest(Schema.Struct({ ...standard, ...ToolResultFields }), [ContentBlock]),
  Schema.StructWithRest(Schema.Struct({ ...custom, ...ToolResultFields }), [ContentBlock]),
]);

export const InstalledToolResultKind = Schema.Union([
  Schema.StructWithRest(Schema.Struct({ ...standard, is_error: errorFlag }), [ContentBlock]),
  Schema.StructWithRest(Schema.Struct({ ...custom, is_error: errorFlag }), [ContentBlock]),
]);

export type InstalledToolResult = typeof InstalledToolResult.Type;

export const InstalledToolResultJson = Schema.fromJsonString(InstalledToolResult);

export const InstalledToolSubmission = Schema.Union([
  Schema.Struct({ event: InstalledToolResult }),
  Schema.Struct({ toolId: ModelToolCallId }),
]);

export const InstalledToolRecovery = Schema.Struct({
  workId: ManagedWorkerClaim.fields.workId,
  generation: ManagedWorkerAllocation.fields.generation,
});

export const InstalledToolDelivery = Schema.Struct({
  workId: ManagedWorkerClaim.fields.workId,
  toolId: ModelToolCallId,
  resultDigest: Schema.String.check(Schema.isPattern(SHA256_PATTERN)),
  isAccepted: Schema.Boolean,
});

export const InstalledToolReceipt = Schema.Struct({
  toolId: ModelToolCallId,
  generation: RecordId,
  event: InstalledToolResult,
});

type ToolResultInput = { readonly event: typeof InstalledToolResultKind.Type };

type ToolResultComparison = {
  readonly submitted: Readonly<Record<string, unknown>>;
  readonly accepted: Readonly<Record<string, unknown>>;
};

export function matchesToolResult({ submitted, accepted }: ToolResultComparison): boolean {
  const { id, processed_at: processedAt, ...result } = accepted;

  if (typeof id !== 'string' || id.length === 0 || typeof processedAt !== 'string' || processedAt.length === 0) {
    return false;
  }

  return Equal.equals(submitted, result);
}

export function installedToolResultId({ event }: ToolResultInput): ModelToolCallId {
  if (event.type === ToolResultType.Standard) {
    return event.tool_use_id;
  }

  return event.custom_tool_use_id;
}
