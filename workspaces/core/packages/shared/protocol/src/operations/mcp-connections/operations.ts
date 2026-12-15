import { HttpMethod, RecordText, wireStruct, BYTES_PER_KIBIBYTE, boundedText, Bytes } from '@mechane/records';
import { Schema } from 'effect';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WorkspacePath } from '../workspaces/schemas.ts';

const READ_MAX_BYTES = 16 * BYTES_PER_KIBIBYTE;
const Status = { Available: 'available', Connected: 'connected', Unavailable: 'unavailable' } as const;
const Names = Schema.Array(Schema.NonEmptyString);
const Connection = wireStruct({
  fields: {
    id: Schema.NonEmptyString,
    label: Schema.NonEmptyString,
    resource: RecordText,
    scopes: Names,
    tools: Names,
    allowedTools: Names,
    status: Schema.Enum(Status),
  },
});

const ownerOperation = {
  access: Access.Owner,
  params: WorkspacePath,
  query: NoFields,
  errors: [],
  method: HttpMethod.Post,
} as const;

const path = '/api/v1/workspaces/:workspace_id/mcp-connections';

export const MCP_CONNECTION_OPERATIONS = {
  listMcpConnections: {
    ...ownerOperation,
    method: HttpMethod.Get,
    path,
    body: NoFields,
    output: Schema.Struct({ connections: Schema.Array(Connection) }),
  },
  authorizeMcpConnection: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/mcp-connections/authorize',
    body: wireStruct({
      fields: {
        id: Schema.NonEmptyString,
        allowedTools: Schema.NonEmptyArray(Schema.NonEmptyString).check(Schema.isUnique()),
      },
    }),
    output: wireStruct({ fields: { authorizationUrl: Schema.NonEmptyString } }),
  },
  readMcpConnection: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/mcp-connections/read',
    body: Schema.Struct({
      id: Schema.NonEmptyString,
      tool: Schema.NonEmptyString,
      input: Schema.Record(Schema.String, Schema.Unknown),
    }),
    output: Schema.Struct({ text: boundedText({ maxBytes: Bytes.make(READ_MAX_BYTES) }) }),
  },
  disconnectMcpConnection: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/mcp-connections/disconnect',
    body: Schema.Struct({ id: Schema.NonEmptyString }),
    output: Schema.Struct({ revoked: Schema.Boolean }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
