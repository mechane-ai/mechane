import { HttpMethod, wireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import { RequestInvalid, SharingResourceNotFound } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { WorkspacePath } from '../workspaces/schemas.ts';
import {
  AutomationKind,
  CodeExchange,
  ConsentRequestId,
  Revocation,
  SharedAgent,
  SharedAutomations,
  SharedResourceId,
  SharedRuns,
  SharingGrantId,
  SharingGrants,
  SharingPreview,
  SharingRequest,
  SharingSelection,
  SharingToken,
} from './schemas.ts';

const shared = {
  method: HttpMethod.Get,
  access: Access.SharingGrant,
  params: NoFields,
  query: NoFields,
  body: NoFields,
  errors: [RequestInvalid, SharingResourceNotFound],
} as const;

const owner = { ...shared, params: WorkspacePath, access: Access.Owner } as const;
const OptionalDeadline = Schema.optionalKey(WireTime);
const client = { ...shared, method: HttpMethod.Post, access: Access.SharingClient } as const;

export const SHARING_OPERATIONS = {
  startSharingRequest: {
    ...client,
    path: '/api/v1/sharing/requests',
    body: SharingRequest,
    output: wireStruct({ fields: { authorizationUrl: Schema.NonEmptyString, expiresAt: OptionalDeadline } }),
  },
  previewSharingRequest: {
    ...shared,
    access: Access.Principal,
    path: '/api/v1/sharing/requests/:request_id',
    params: wireStruct({ fields: { requestId: ConsentRequestId } }),
    output: SharingPreview,
  },
  approveSharingRequest: {
    ...owner,
    method: HttpMethod.Post,
    path: '/api/v1/workspaces/:workspace_id/sharing/authorizations',
    body: SharingSelection,
    output: wireStruct({ fields: { redirectUrl: Schema.NonEmptyString } }),
  },
  exchangeSharingCode: { ...client, path: '/api/v1/sharing/token', body: CodeExchange, output: SharingToken },
  readSharedAgent: { ...shared, path: '/api/v1/shared/agent', output: SharedAgent },
  listSharedAutomations: { ...shared, path: '/api/v1/shared/automations', output: SharedAutomations },
  listSharedRuns: {
    ...shared,
    path: '/api/v1/shared/automations/:kind/:id/runs',
    params: wireStruct({ fields: { kind: AutomationKind, id: SharedResourceId } }),
    output: SharedRuns,
  },
  disconnectSharedGrant: { ...shared, method: HttpMethod.Delete, path: '/api/v1/shared/grant', output: Revocation },
  listSharingGrants: { ...owner, path: '/api/v1/workspaces/:workspace_id/sharing/grants', output: SharingGrants },
  revokeSharingGrant: {
    ...owner,
    method: HttpMethod.Delete,
    path: '/api/v1/workspaces/:workspace_id/sharing/grants/:grant_id',
    params: wireStruct({ fields: { workspaceId: WorkspaceId, grantId: SharingGrantId } }),
    output: Revocation,
  },
} as const satisfies Readonly<Record<string, Operation>>;
