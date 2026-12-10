import { SHA256_DIGEST_PATTERN, wireStruct } from '@mechane/records';
import { Release, Revision } from '@mechane/releases';
import { Schema } from 'effect';
import { SERVICE } from './constants.ts';

/** Health identifies the service and the immutable release it serves. */
export const Health = Schema.Struct({ service: Schema.Literal(SERVICE), release: Release });

export type Health = typeof Health.Type;

const GuestImageDigest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));

/** Readiness confirms the running release, applied database schema, and optional container guest digest. */
export const Readiness = wireStruct({
  fields: {
    release: Release,
    runtimeRevision: Revision,
    storageRevision: Schema.Int,
    guestImageDigest: Schema.optionalKey(GuestImageDigest),
  },
});

export type Readiness = typeof Readiness.Type;
