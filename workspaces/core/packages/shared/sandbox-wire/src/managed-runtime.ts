import { ADDITIONAL_HOSTS_MAX_COUNT, PublicHostname, SandboxWebAccess } from '@mechane/deployment';
import { SHA256_DIGEST_PATTERN, wireStruct } from '@mechane/records';
import { Option, Schema } from 'effect';
import { SandboxTools } from './tools/schemas.ts';

/** Supported installed runtime execution modes for self-hosted environments. */
const ManagedRuntimeMode = { Installed: 'installed' } as const;

/** A SHA-256 digest identifying a container guest image or canonical runtime specification. */
export const ImageDigest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));

export type ImageDigest = typeof ImageDigest.Type;

/** Non-secret runtime digest passed into the guest environment when running an immutable runtime. */
export const RuntimeDigestVariable = Schema.OptionFromOptionalKey(ImageDigest);

/** Non-secret container image digest passed into the guest environment when pinned. */
export const ImageDigestVariable = Schema.OptionFromOptionalKey(ImageDigest);

/** Frozen egress networking policy carried by an immutable installed runtime. */
const ManagedRuntimeNetworking = wireStruct({
  fields: {
    webAccess: Schema.Enum(SandboxWebAccess),
    additionalHosts: Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT)),
  },
});

/** Frozen runtime specification bound to an immutable installed environment and its session sandbox. */
export const ManagedRuntimeSpec = wireStruct({
  fields: {
    mode: Schema.Literal(ManagedRuntimeMode.Installed),
    imageDigest: Schema.OptionFromNullOr(ImageDigest),
    additionalTools: SandboxTools,
    networking: ManagedRuntimeNetworking,
    digest: ImageDigest,
  },
});

export type ManagedRuntimeSpec = typeof ManagedRuntimeSpec.Type;
export type ManagedRuntimeSpecWire = typeof ManagedRuntimeSpec.Encoded;

const IMAGE_DIGEST_SUFFIX = /@(sha256:[0-9a-f]{64})$/u;

type ImageReferenceInput = { readonly image: Option.Option<string> };

/** Extracts a trailing `@sha256:...` digest from a container image reference when present. */
export function extractImageDigest({ image }: ImageReferenceInput): Option.Option<ImageDigest> {
  if (Option.isNone(image)) {
    return Option.none();
  }

  const match = IMAGE_DIGEST_SUFFIX.exec(image.value.trim());

  if (match === null || match[1] === undefined) {
    return Option.none();
  }

  return Option.some(match[1]);
}

function imageRepositoryPrefix(reference: string): string {
  const trimmed = reference.trim();
  const digestIndex = trimmed.indexOf('@');

  if (digestIndex !== -1) {
    return trimmed.slice(0, digestIndex);
  }

  const lastSlash = trimmed.lastIndexOf('/');
  const tagIndex = trimmed.indexOf(':', lastSlash + 1);

  if (tagIndex !== -1) {
    return trimmed.slice(0, tagIndex);
  }

  return trimmed;
}

type DeriveRuntimeImageInput = {
  readonly installationImage: Option.Option<string>;
  readonly runtime: Option.Option<ManagedRuntimeSpec>;
};

/** Derives a container image from the installation repository prefix and a validated runtime digest. */
export function deriveRuntimeImage({ installationImage, runtime }: DeriveRuntimeImageInput): Option.Option<string> {
  if (Option.isNone(installationImage)) {
    return Option.none();
  }

  const pinnedDigest = Option.flatMap(runtime, (spec) => spec.imageDigest);

  if (Option.isNone(pinnedDigest)) {
    return installationImage;
  }

  const prefix = imageRepositoryPrefix(installationImage.value);

  return Option.some(`${prefix}@${pinnedDigest.value}`);
}
