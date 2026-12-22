import {
  catalog,
  KeyList,
  KeyMetadata,
  Principal,
  RevokedWorkspaceServiceKey,
  Workspace,
  WorkspaceServicePrincipal,
} from '@mechane/protocol';
import { ManagedSessionId, RoutineId, wireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import { CredentialSource } from '../constants.ts';

/** What `mechane auth login` reports: the account, its new login key, and the file that saved it, never the token. */
const LoginResult = wireStruct({
  fields: { origin: Schema.String, principal: Principal, key: KeyMetadata, credentialsFile: Schema.String },
});

type LoginResult = typeof LoginResult.Type;

/** What `mechane auth logout` reports: the login key it revoked, and the saved login it removed. */
const LogoutResult = wireStruct({
  fields: { origin: Schema.String, key: KeyMetadata, credentialsFile: Schema.String },
});

type LogoutResult = typeof LogoutResult.Type;

/** What `mechane auth status` reports: the account, the key the CLI sent and where it came from, and the workspaces. */
const StatusResult = wireStruct({
  fields: {
    origin: Schema.String,
    credentialSource: Schema.Enum(CredentialSource),
    principal: Principal,
    key: KeyMetadata,
    workspaces: Schema.Array(Workspace),
  },
});

type StatusResult = typeof StatusResult.Type;

/** What `mechane key create` reports: the new key and the file that holds its token, never the token. */
const KeyCreateResult = wireStruct({ fields: { principal: Principal, key: KeyMetadata, keyFile: Schema.String } });

type KeyCreateResult = typeof KeyCreateResult.Type;

const WakeAuthorizationResult = wireStruct({
  fields: {
    workspaceId: WorkspaceId,
    sessionId: ManagedSessionId,
    targetFile: Schema.String,
    grant: catalog.inspectExoWake.output,
  },
});

const WakeReviewPairResult = wireStruct({
  fields: {
    origin: Schema.String,
    workspaceId: WorkspaceId,
    sessionId: ManagedSessionId,
    pairId: RoutineId,
    expiresAt: Schema.DateTimeUtcFromString,
    pairingUrl: Schema.String,
  },
});

const WakeReviewResult = wireStruct({
  fields: {
    origin: Schema.String,
    workspaceId: WorkspaceId,
    sessionId: ManagedSessionId,
    request: catalog.getReviewClientRequest.output,
  },
});

/** Credential outputs expose metadata and saved-file paths without bearer tokens. */
export const ACCESS_OUTPUTS = {
  'auth login': LoginResult,
  'auth status': StatusResult,
  'auth logout': LogoutResult,
  'key create': KeyCreateResult,
  'session sealed-grant': catalog.configureExoRuns.output,
  'session sealed-revoke': catalog.configureExoRuns.output,
  'session wake-authorize': WakeAuthorizationResult,
  'session wake-review-pair': WakeReviewPairResult,
  'session wake-review': WakeReviewResult,
  'session wake-decide': catalog.decideReviewClientRequest.output,
  'key list': KeyList,
  'key revoke': KeyMetadata,
  'service-principal show': WorkspaceServicePrincipal,
  'service-principal rotate': WorkspaceServicePrincipal,
  'service-principal revoke': RevokedWorkspaceServiceKey,
} as const;
