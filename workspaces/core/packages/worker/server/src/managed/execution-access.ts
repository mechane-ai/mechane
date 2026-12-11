import { computeExecutionAccessDigest } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import { ExecutionAccess, RestrictedCommand } from '@mechane/protocol';
import { HttpStatusCode, RecordId } from '@mechane/records';
import { Order, Record, Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';
import type { ManagedRequest } from './types.ts';

const ExecutionAccessQuery = Schema.Struct({ grantee_principal_id: Schema.optionalKey(Schema.String) });

const ExecutionAccessBody = Schema.Struct({
  variables: Schema.Record(Schema.String, Schema.String),
  secrets: Schema.Record(Schema.String, Schema.String),
  restricted_command: Schema.optionalKey(Schema.Unknown),
  grantee_principal_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

type EncodedAccess = typeof ExecutionAccess.Encoded;

export type ManagedAgentExecutionAccess = EncodedAccess & {
  readonly type: 'agent_execution_access';
  readonly agent_id: string;
  readonly grantee_principal_id: string;
  readonly configured: boolean;
  readonly digest: string;
};

type ExecutionAccessStore = Pick<ControlStore['managed']['installed']['commandAccess'], 'get' | 'set'>;

type ExecutionAccessRouteInput = Pick<ManagedRequest, 'operation' | 'params' | 'query' | 'body' | 'scope'> & {
  readonly store: { readonly managed: { readonly installed: { readonly commandAccess: ExecutionAccessStore } } };
};

type ResolveGranteeInput = { readonly requested: string | null | undefined; readonly fallbackPrincipalId: string };

type PresentAccessInput = {
  readonly agentId: string;
  readonly granteePrincipalId: string;
  readonly access: ExecutionAccess | null;
};

function sortEntries(entries: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const ordered: Record<string, string> = {};

  for (const key of Record.keys(entries).toSorted(Order.String)) {
    const value = entries[key];

    if (value !== undefined) {
      ordered[key] = value;
    }
  }

  return ordered;
}

function resolveGranteePrincipalId({ requested, fallbackPrincipalId }: ResolveGranteeInput): string {
  if (requested === undefined || requested === null) {
    return fallbackPrincipalId;
  }

  if (!Schema.is(RecordId)(requested)) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Invalid grantee_principal_id');
  }

  return requested;
}

function presentExecutionAccess({
  agentId,
  granteePrincipalId,
  access,
}: PresentAccessInput): ManagedAgentExecutionAccess {
  const variables = sortEntries(access?.variables ?? {});
  const secrets = sortEntries(access?.secrets ?? {});

  const digest = computeExecutionAccessDigest(access ?? { variables, secrets });
  const presented: ManagedAgentExecutionAccess = {
    type: 'agent_execution_access',
    agent_id: agentId,
    grantee_principal_id: granteePrincipalId,
    configured: access !== null,
    variables,
    secrets,
    digest,
  };

  const restrictedCommand = access?.restrictedCommand;

  if (restrictedCommand === undefined) {
    return presented;
  }

  const secretsInOrder = sortEntries(restrictedCommand.secrets);
  const command = Schema.encodeSync(RestrictedCommand)({ ...restrictedCommand, secrets: secretsInOrder });

  return { ...presented, restricted_command: command };
}

export async function handleAgentExecutionAccess({
  operation,
  params,
  query,
  body,
  scope,
  store,
}: ExecutionAccessRouteInput): Promise<ManagedAgentExecutionAccess> {
  if (!scope.isAdmin) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Managing agent execution access requires an administrator.');
  }

  const agentId = params['agent_id'];

  if (agentId === undefined || agentId.length === 0) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'An agent ID is required');
  }

  const commandAccess = store.managed.installed.commandAccess;

  if (operation === 'MechaneGetAgentExecutionAccess') {
    const decodedQuery = Schema.decodeUnknownSync(ExecutionAccessQuery)(query);
    const granteePrincipalId = resolveGranteePrincipalId({
      requested: decodedQuery.grantee_principal_id,
      fallbackPrincipalId: scope.principalId,
    });

    const access = await commandAccess.get({ scope, agentId, granteePrincipalId });

    return presentExecutionAccess({ agentId, granteePrincipalId, access });
  }

  if (operation === 'MechanePutAgentExecutionAccess') {
    const decodedBody = Schema.decodeUnknownResult(ExecutionAccessBody)(body);

    if (decodedBody._tag === 'Failure') {
      throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Invalid command access configuration');
    }

    const { grantee_principal_id: requested, ...access } = decodedBody.success;
    const granteePrincipalId = resolveGranteePrincipalId({ requested, fallbackPrincipalId: scope.principalId });

    const decodedAccess = Schema.decodeUnknownResult(ExecutionAccess, { onExcessProperty: 'error' })(access);

    if (decodedAccess._tag === 'Failure') {
      throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Invalid command access configuration');
    }

    const saved = await commandAccess.set({ scope, agentId, granteePrincipalId, access: decodedAccess.success });

    return presentExecutionAccess({ agentId, granteePrincipalId, access: saved });
  }

  throw new ManagedHttpError(HttpStatusCode.NotFound, 'Unknown agent execution access operation');
}
