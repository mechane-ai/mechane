import { BYTES_PER_MEBIBYTE, ModelToolCallId, RecordId } from '@mechane/records';
import { Schema } from 'effect';
import { ManagedWorkerClaim } from './managed-work.ts';

export const INSTALLED_TOOL_CHECKPOINT = 'workspace/tool-checkpoint';
export const INSTALLED_TOOL_DELIVERY = 'workspace/tool-delivery';
export const INSTALLED_TOOL_RECOVERY = 'workspace/tool-recovery';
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

export const InstalledToolDelivery = Schema.Struct({ toolId: ModelToolCallId });

export const InstalledToolSubmission = Schema.Union([
  Schema.Struct({ event: InstalledToolResult }),
  InstalledToolDelivery,
]);

export const InstalledToolRecovery = Schema.Struct({ workId: ManagedWorkerClaim.fields.workId });

export const InstalledToolReceipt = Schema.Struct({
  toolId: ModelToolCallId,
  generation: RecordId,
  event: InstalledToolResult,
});

type ToolResultInput = { readonly event: typeof InstalledToolResultKind.Type };

export function installedToolResultId({ event }: ToolResultInput): ModelToolCallId {
  if (event.type === ToolResultType.Standard) {
    return event.tool_use_id;
  }

  return event.custom_tool_use_id;
}
