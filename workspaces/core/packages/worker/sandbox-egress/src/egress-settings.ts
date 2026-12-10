import { SandboxWebAccess } from '@mechane/deployment';
import { Result, Schema } from 'effect';
import { EgressGatewayProps, EgressVariables } from './schemas.ts';

class EgressMisconfigured extends Schema.TaggedError<EgressMisconfigured>()('EgressMisconfigured', {
  reason: Schema.String,
}) {}

type EgressSettingsInput = { readonly environment: unknown };
type ResolveEgressInput = { readonly base: EgressVariables; readonly props: unknown };

/** Invalid deployment settings leave the gateway closed. */
export function egressSettings({ environment }: EgressSettingsInput): EgressVariables {
  const decoded = Schema.decodeUnknownResult(EgressVariables)(environment);
  const checked = Result.mapError(decoded, () => new EgressMisconfigured({ reason: 'invalid deployment origin' }));

  return Result.getOrThrow(checked);
}

/** Applies per-container egress props while clamping web access to the installation ceiling. */
export function resolveEgressSettings({ base, props }: ResolveEgressInput): EgressVariables {
  const decoded = Schema.decodeUnknownResult(EgressGatewayProps, { onExcessProperty: 'error' })(props ?? {});
  const checked = Result.mapError(decoded, () => new EgressMisconfigured({ reason: 'invalid gateway props' }));
  const override = Result.getOrThrow(checked);

  let effectiveWebAccess = base.webAccess;

  if (base.webAccess === SandboxWebAccess.Public && override.webAccess !== undefined) {
    effectiveWebAccess = override.webAccess;
  }

  return {
    origin: base.origin,
    runtimeOrigin: base.runtimeOrigin,
    installationHosts: base.installationHosts,
    hosts: override.hosts ?? base.hosts,
    webAccess: effectiveWebAccess,
  };
}
