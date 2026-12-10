import {
  ADDITIONAL_HOSTS_MAX_COUNT,
  OriginProtocol,
  PublicHostname,
  SANDBOX_VARIABLES,
  SandboxWebAccess,
  SecureOrigin,
} from '@mechane/deployment';
import { renamedWireStruct } from '@mechane/records';
import { Effect, Schema } from 'effect';

const AdditionalHosts = Schema.fromJsonString(
  Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT)),
).pipe(Schema.withDecodingDefaultKey(Effect.succeed('[]')));

const InstallationHosts = Schema.fromJsonString(Schema.Array(PublicHostname)).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed('[]')),
);

/** Optional per-container egress overrides passed via `state.exports.EgressGateway({ props })`. */
export const EgressGatewayProps = Schema.Struct({
  webAccess: Schema.optionalKey(Schema.Enum(SandboxWebAccess)),
  hosts: Schema.optionalKey(Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT))),
});

export type EgressGatewayProps = typeof EgressGatewayProps.Type;

/** The canonical application can receive leased worker operations. Installation aliases remain private. */
export const EgressVariables = renamedWireStruct({
  fields: {
    origin: SecureOrigin,
    runtimeOrigin: SecureOrigin,
    installationHosts: InstallationHosts,
    hosts: AdditionalHosts,
    webAccess: Schema.Enum(SandboxWebAccess).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(SandboxWebAccess.Packages)),
    ),
  },
  renames: {
    origin: SANDBOX_VARIABLES.origin,
    runtimeOrigin: SANDBOX_VARIABLES.runtimeOrigin,
    installationHosts: SANDBOX_VARIABLES.installationHosts,
    hosts: SANDBOX_VARIABLES.sandboxHosts,
    webAccess: SANDBOX_VARIABLES.sandboxWebAccess,
  },
});

export type EgressVariables = typeof EgressVariables.Type;

const EGRESS_PROTOCOLS: ReadonlySet<string> = new Set([OriginProtocol.Secure, OriginProtocol.Loopback]);

/** Only default HTTP(S) ports can cross the container intercept boundary. */
export const EgressDestination = Schema.URLFromString.check(
  Schema.makeFilter((url) => EGRESS_PROTOCOLS.has(url.protocol)),
  Schema.makeFilter((url) => url.username === '' && url.password === ''),
  Schema.makeFilter((url) => url.port === '' && url.hash === ''),
);

export type EgressDestination = typeof EgressDestination.Type;
