import { ExoGarminKey, ExoGarminSettings, RequestConflict, RequestInvalid } from '@mechane/protocol';
import type { CredentialValue, ExecutionAccess } from '@mechane/protocol';
import { SHA256_PATTERN } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { sha256Hex } from '../managed/upload.ts';
import type { ApprovedSource } from './handoff.ts';

type GarminAssignment = {
  readonly source: ApprovedSource;
  readonly grantId: string;
  readonly garminKey: CredentialValue | undefined;
  readonly current: ExecutionAccess | null;
};

type GarminCommand = {
  readonly variables: ExecutionAccess['variables'];
  readonly secrets: { readonly GARMIN_PERSONAL_KEY: string };
};

function personalKeyRef({ source, grantId }: GarminAssignment): string {
  return `garmin-${source.sourceId}-${grantId}-personal`;
}

async function keyFingerprint({ current, garminKey, source }: GarminAssignment): Promise<string> {
  if (source.savedKeyFingerprint) {
    if (garminKey !== undefined) throw new RequestConflict({ reason: 'Use the reviewed Garmin key.' });
    return source.savedKeyFingerprint;
  }
  if (current !== null) {
    const existing = current.variables['GARMIN_KEY_SHA256'];

    if (garminKey !== undefined || existing === undefined || !SHA256_PATTERN.test(existing)) {
      throw new RequestConflict({ reason: 'Renewal requires the original Garmin Personal key binding.' });
    }

    return existing;
  }

  if (!Schema.is(ExoGarminKey)(garminKey)) {
    throw new RequestInvalid({ reason: 'Check your Garmin Personal key.' });
  }

  const value = Redacted.value(garminKey);
  const bytes = new TextEncoder().encode(value);

  return await sha256Hex(bytes);
}

export async function garminCommand(input: GarminAssignment): Promise<GarminCommand> {
  const { garmin, sourceKind } = input.source;

  if (sourceKind !== 'protected-stream' || !Schema.is(ExoGarminSettings)(garmin)) {
    throw new RequestInvalid({ reason: 'Check the Garmin source settings and activity owner.' });
  }

  const variables: Record<string, string> = {
    GARMIN_SCHEMA: garmin.schema,
    GARMIN_FROM_DATE: garmin.fromDate,
    GARMIN_TIME_ZONE: garmin.timeZone,
    GARMIN_KEY_SHA256: await keyFingerprint(input),
  };

  if (garmin.ownerId !== undefined) {
    variables['GARMIN_OWNER_ID'] = garmin.ownerId;
  }

  return { variables, secrets: { GARMIN_PERSONAL_KEY: personalKeyRef(input) } };
}
