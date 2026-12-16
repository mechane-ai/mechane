import { HttpStatusCode, RecordId } from '@mechane/records';
import { Result, Schema } from 'effect';
import type { JWTPayload } from 'jose';
import { ManagedHttpError } from '../managed/http-error.ts';
import { hasStableSubject } from './settings.ts';
import type { ManagedIdentityIssuer } from './settings.ts';

const SUBJECT_MAX_CHARS = 512;
const MILLISECONDS_PER_SECOND = 1000;
const PositiveInteger = Schema.Int.check(Schema.isGreaterThan(0));
const OriginClaims = Schema.Struct({ contextId: RecordId, sourceMs: PositiveInteger, issuedSeconds: PositiveInteger });

type GroupMatch = { readonly pattern: string; readonly group: string };
type IdentityInput = { readonly issuer: ManagedIdentityIssuer; readonly claims: JWTPayload; readonly nowMs: number };

function sessionOrigin({ issuer, claims, nowMs }: IdentityInput) {
  const sourceMs = claims['mechane_source_ms'];
  const contextId = claims['mechane_context_id'];

  if (sourceMs === undefined && contextId === undefined) {
    return;
  }

  const decoded = Schema.decodeUnknownResult(OriginClaims, { onExcessProperty: 'error' })({
    contextId,
    sourceMs,
    issuedSeconds: claims.iat,
  });

  if (Result.isFailure(decoded)) {
    throw new ManagedHttpError(HttpStatusCode.Unauthorized, 'Invalid session origin claims');
  }

  const origin = decoded.success;
  const sourceSeconds = Math.floor(origin.sourceMs / MILLISECONDS_PER_SECOND);
  const nowSeconds = Math.floor(nowMs / MILLISECONDS_PER_SECOND);

  if (sourceSeconds > origin.issuedSeconds || origin.issuedSeconds > nowSeconds || origin.sourceMs > nowMs) {
    throw new ManagedHttpError(HttpStatusCode.Unauthorized, 'Invalid session origin time');
  }

  return { issuer: issuer.issuer_url, contextId: origin.contextId, sourceMs: origin.sourceMs };
}

function matchesGroup({ pattern, group }: GroupMatch): boolean {
  const rule = Array.from(pattern);
  const value = Array.from(group);
  const cursor = { position: 0, step: 0, star: -1, resume: 0 };

  while (cursor.position < value.length) {
    const character = rule[cursor.step];

    if (character === '*') {
      cursor.star = cursor.step;
      cursor.resume = cursor.position;
      cursor.step += 1;
    } else if (character === '?' || character === value[cursor.position]) {
      cursor.position += 1;
      cursor.step += 1;
    } else {
      if (cursor.star === -1) {
        return false;
      }

      cursor.resume += 1;
      cursor.position = cursor.resume;
      cursor.step = cursor.star + 1;
    }
  }

  return rule.slice(cursor.step).every((character) => character === '*');
}

function claimAt(claims: JWTPayload, path: string): unknown {
  if (!path.startsWith('/')) {
    if (Object.hasOwn(claims, path)) {
      return claims[path];
    }

    return undefined;
  }

  const steps = path.slice(1).split('/');
  const cursor: { value: unknown } = { value: claims };

  for (const encoded of steps) {
    const segment = encoded.replaceAll('~1', '/').replaceAll('~0', '~');

    if (typeof cursor.value !== 'object' || cursor.value === null || !Object.hasOwn(cursor.value, segment)) {
      return undefined;
    }

    cursor.value = Reflect.get(cursor.value, segment);
  }

  return cursor.value;
}

function claimGroups(value: unknown): ReadonlyArray<unknown> {
  if (Array.isArray(value)) {
    return value;
  }

  return [];
}

export function oidcIdentity({ issuer, claims, nowMs }: IdentityInput) {
  const subjectClaim = issuer.subject_claim ?? 'sub';
  const subject = claimAt(claims, subjectClaim);

  if (typeof subject !== 'string') {
    return null;
  }

  if (subject.length === 0 || subject.includes('\u0000') || subject.length > SUBJECT_MAX_CHARS) {
    return null;
  }

  const groups = claimAt(claims, issuer.groups_claim ?? 'groups');
  const names = claimGroups(groups);

  const matches = (issuer.roles ?? []).filter((rule) =>
    names.some((group) => typeof group === 'string' && matchesGroup({ pattern: rule.group, group })),
  );

  const role =
    ['admin', 'developer', 'user'].find((level) => matches.some((rule) => rule.role === level)) ?? issuer.default_role;

  const sharesActorSubject = hasStableSubject(issuer);
  const identity = { subject, subjectClaim, role, sharesActorSubject };

  if (sharesActorSubject && issuer.trusted_source_group !== undefined && names.includes(issuer.trusted_source_group)) {
    return { ...identity, origin: sessionOrigin({ issuer, claims, nowMs }) };
  }

  return { ...identity, origin: undefined };
}
