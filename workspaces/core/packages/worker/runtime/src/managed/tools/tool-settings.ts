import { Schema } from 'effect';

export const TOOL_OVERRIDES = 'configs';
export const ENABLED_FIELD = 'enabled';
const SERVER_NAME_MAX_CHARACTERS = 255;

const ObjectFields = Schema.Record(Schema.String, Schema.Unknown);
const OptionalSettings = Schema.optional(Schema.NullOr(ObjectFields));
const Overrides = Schema.optional(Schema.Array(ObjectFields));

export const Toolsets = Schema.Array(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal('agent_toolset_20260401'),
      [TOOL_OVERRIDES]: Overrides,
      default_config: OptionalSettings,
    }),
    Schema.Struct({
      type: Schema.Literal('mcp_toolset'),
      mcp_server_name: Schema.NonEmptyString.check(Schema.isMaxLength(SERVER_NAME_MAX_CHARACTERS)),
      [TOOL_OVERRIDES]: Overrides,
      default_config: OptionalSettings,
    }),
    Schema.Struct({
      type: Schema.Literal('custom'),
      name: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,128}$/u)),
      description: Schema.NonEmptyString,
      input_schema: ObjectFields,
    }),
  ]),
);
