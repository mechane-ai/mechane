import { ManagedStoreError } from '@mechane/authority-store';
import { ADDITIONAL_HOSTS_MAX_COUNT, PublicHostname, SandboxWebAccess } from '@mechane/deployment';
import { HttpStatusCode } from '@mechane/records';
import { ImageDigest, ManagedRuntimeSpec, SandboxTools, SandboxToolTarget } from '@mechane/sandbox-wire';
import type { ManagedRuntimeSpecWire, SandboxTool } from '@mechane/sandbox-wire';
import { Order, Schema } from 'effect';
import { createHash } from 'node:crypto';

export type InstallationRuntimeDefaults = {
  readonly guestImageDigest: ImageDigest | null;
  readonly additionalTools: SandboxTools;
  readonly webAccess: SandboxWebAccess;
  readonly additionalHosts: ReadonlyArray<PublicHostname>;
};

const RequestedNetworking = Schema.Struct({
  web_access: Schema.optionalKey(Schema.NullOr(Schema.Enum(SandboxWebAccess))),
  additional_hosts: Schema.optionalKey(
    Schema.NullOr(Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT))),
  ),
});

export const RequestedEnvironmentRuntime = Schema.Struct({
  mode: Schema.Literal('installed'),
  image_digest: Schema.optionalKey(Schema.NullOr(ImageDigest)),
  additional_tools: Schema.optionalKey(Schema.NullOr(SandboxTools)),
  networking: Schema.optionalKey(Schema.NullOr(RequestedNetworking)),
});

export type RequestedEnvironmentRuntime = typeof RequestedEnvironmentRuntime.Type;

const StoredRuntimeSpec = Schema.Struct({
  mode: Schema.Literal('installed'),
  image_digest: Schema.NullOr(ImageDigest),
  additional_tools: SandboxTools,
  networking: Schema.Struct({
    web_access: Schema.Enum(SandboxWebAccess),
    additional_hosts: Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT)),
  }),
});

export type StoredRuntimeSpecWire = typeof StoredRuntimeSpec.Encoded;

const encodeStoredRuntimeSpec = Schema.encodeSync(StoredRuntimeSpec);
const decodeStoredRuntimeSpec = Schema.decodeUnknownSync(StoredRuntimeSpec);

const CANONICAL_TOOL_TARGETS = [
  SandboxToolTarget.DarwinArm64,
  SandboxToolTarget.LinuxArm64,
  SandboxToolTarget.LinuxX64,
] as const;

type CanonicalToolArchive = { readonly executable: string; readonly sha256: string; readonly url: string };

function canonicalToolTargets(
  targets: StoredRuntimeSpecWire['additional_tools'][number]['targets'],
): Readonly<Record<string, CanonicalToolArchive>> {
  const ordered: Record<string, CanonicalToolArchive> = {};

  for (const targetKey of CANONICAL_TOOL_TARGETS) {
    const archive = targets[targetKey];

    if (archive !== undefined) {
      ordered[targetKey] = { executable: archive.executable, sha256: archive.sha256, url: archive.url };
    }
  }

  return ordered;
}

function canonicalTools(tools: SandboxTools): SandboxTools {
  return tools.toSorted((left: SandboxTool, right: SandboxTool) => Order.String(left.name, right.name));
}

function canonicalHosts(hosts: ReadonlyArray<PublicHostname>): ReadonlyArray<PublicHostname> {
  return [...new Set(hosts)].toSorted(Order.String);
}

/** Computes a deterministic SHA-256 digest over the canonical JSON encoding of a frozen runtime specification. */
export function computeRuntimeDigest({ spec }: { readonly spec: StoredRuntimeSpecWire }): ImageDigest {
  const canonicalPayload = {
    additional_tools: spec.additional_tools.map((tool) => ({
      name: tool.name,
      targets: canonicalToolTargets(tool.targets),
      version: tool.version,
      version_output: tool.version_output,
    })),
    image_digest: spec.image_digest,
    mode: spec.mode,
    networking: { additional_hosts: spec.networking.additional_hosts, web_access: spec.networking.web_access },
  };

  const canonical = JSON.stringify(canonicalPayload);
  const hash = createHash('sha256').update(canonical).digest('hex');

  return `sha256:${hash}`;
}

type ResolveRuntimeInput = {
  readonly requested: RequestedEnvironmentRuntime;
  readonly defaults: InstallationRuntimeDefaults;
  readonly isAttestedImageDigest: (digest: ImageDigest) => Promise<boolean>;
};

export type ResolvedEnvironmentRuntime = { readonly spec: StoredRuntimeSpecWire; readonly digest: ImageDigest };

/** Freezes and validates an immutable installed runtime against installation ceilings and attested digests. */
export async function resolveEnvironmentRuntime({
  requested,
  defaults,
  isAttestedImageDigest,
}: ResolveRuntimeInput): Promise<ResolvedEnvironmentRuntime> {
  const requestedWebAccess = requested.networking?.web_access ?? defaults.webAccess;

  if (defaults.webAccess === SandboxWebAccess.Packages && requestedWebAccess === SandboxWebAccess.Public) {
    throw new ManagedStoreError(
      HttpStatusCode.BadRequest,
      'Requested networking.web_access exceeds the installation ceiling.',
    );
  }

  let imageDigest = defaults.guestImageDigest;

  if (requested.image_digest !== undefined && requested.image_digest !== null) {
    const candidate = requested.image_digest;
    const isCurrent = defaults.guestImageDigest !== null && candidate === defaults.guestImageDigest;

    if (!isCurrent && !(await isAttestedImageDigest(candidate))) {
      throw new ManagedStoreError(
        HttpStatusCode.BadRequest,
        'Requested image_digest is not attested for this installation.',
      );
    }

    imageDigest = candidate;
  }

  const tools = canonicalTools(requested.additional_tools ?? defaults.additionalTools);
  const additionalHosts = canonicalHosts(requested.networking?.additional_hosts ?? defaults.additionalHosts);

  const spec = encodeStoredRuntimeSpec({
    mode: 'installed',
    image_digest: imageDigest,
    additional_tools: tools,
    networking: { web_access: requestedWebAccess, additional_hosts: additionalHosts },
  });

  const digest = computeRuntimeDigest({ spec });

  return { spec, digest };
}

type PresentRuntimeInput = { readonly spec: unknown; readonly digest: ImageDigest };

/** Presents a stored immutable runtime specification with its canonical digest and immutability marker. */
export function presentEnvironmentRuntime({ spec, digest }: PresentRuntimeInput) {
  const decoded = decodeStoredRuntimeSpec(spec);
  const encoded = encodeStoredRuntimeSpec(decoded);

  return { ...encoded, immutable: true as const, digest };
}

/** Decodes a persisted Postgres runtime row into the shared sandbox wire runtime specification. */
export function decodeManagedRuntimeSpec({ spec, digest }: PresentRuntimeInput): ManagedRuntimeSpec {
  const encoded: ManagedRuntimeSpecWire = { ...encodeStoredRuntimeSpec(decodeStoredRuntimeSpec(spec)), digest };

  return Schema.decodeUnknownSync(ManagedRuntimeSpec)(encoded);
}
