import type { RecordId } from '@mechane/records';
import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { DateTime, Option, Schema } from 'effect';

export const TODOIST_PROGRAM_NAME = 'todoist-sync';

const providerKind = {
  Gmail: 'gmail',
  Calendar: 'google-calendar',
  Garmin: 'protected-stream',
  Todoist: 'todoist',
  Librarian: 'file-library',
} as const;
const metric = {
  Sleep: 'garmin.sleep.v1',
  Steps: 'garmin.steps.v1',
  Vo2Max: 'garmin.vo2max.v1',
  Activities: 'garmin.activities.v1',
} as const;
const history = { Month: 1, HalfYear: 6, Year: 12, TwoYears: 24 } as const;

export const ExoImportSourceKind = Schema.Enum(providerKind);
export type ExoImportSourceKind = typeof ExoImportSourceKind.Type;

type Provider = { readonly sourceKind: ExoImportSourceKind };

const providers = {
  [providerKind.Gmail]: { program: 'google/gmail-sync.mjs', destination: '?provider=gmail' },
  [providerKind.Calendar]: { program: 'google/google-calendar-sync.mjs', destination: '' },
  [providerKind.Todoist]: { program: 'todoist/agent.mjs', destination: '?provider=todoist' },
  [providerKind.Librarian]: { program: 'librarian/agent.mjs', destination: '' },
  [providerKind.Garmin]: { program: 'garmin/garmin-sync.mjs', destination: '?provider=garmin' },
} as const;

export const ExoSkillKind = Schema.Literals([providerKind.Todoist, providerKind.Librarian]);
export type ExoSkillKind = typeof ExoSkillKind.Type;
export const isExoSkill = Schema.is(ExoSkillKind);

type Assignment = { readonly sourceId: RecordId; readonly grantId: RecordId };

export function exoWriterReference({ sourceKind, sourceId, grantId }: Provider & Assignment): string {
  return `${sourceKind}-${sourceId}-${grantId}-writer`;
}

export function exoGarminReference({ sourceId, grantId }: Assignment): string {
  return `garmin-${sourceId}-${grantId}-personal`;
}

export function exoImportProgramUrl({ sourceKind }: Provider): string {
  return `https://exo.systems/cli/${providers[sourceKind].program}`;
}

export function exoImportReturnUrl({ sourceKind }: Partial<Provider>): string {
  if (sourceKind === providerKind.Librarian) {
    return 'https://exo.systems/work-items';
  }

  const destination = sourceKind === undefined ? '' : providers[sourceKind].destination;

  return `https://exo.systems/connections${destination}`;
}

const KEY_MAX_BYTES = 8 * BYTES_PER_KIBIBYTE;
export const ExoGarminKey = Schema.RedactedFromValue(
  Schema.String.check(Schema.isPattern(/^[!-~]+$/u), Schema.isMaxLength(KEY_MAX_BYTES)),
);

const CalendarDate = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
  Schema.makeFilter((day) => {
    const parsed = DateTime.make(day);

    return Option.isSome(parsed) && DateTime.formatIsoDate(parsed.value) === day;
  }),
);

const TimeZone = Schema.String.check(
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9._+/-]*$/u),
  Schema.makeFilter((zone) => Option.isSome(DateTime.zoneMakeNamed(zone))),
);

const OWNER_MAX_ID = '9223372036854775807';
const ActivityOwner = Schema.String.check(
  Schema.isPattern(/^[1-9]\d{0,18}$/u),
  Schema.makeFilter((id) => id.length < OWNER_MAX_ID.length || id <= OWNER_MAX_ID),
);

export const ExoGarminSettings = Schema.Struct({
  schema: Schema.Enum(metric),
  fromDate: CalendarDate,
  timeZone: TimeZone,
  ownerId: Schema.optionalKey(ActivityOwner),
}).check(
  Schema.makeFilter((settings) => (settings.schema === metric.Activities) === (settings.ownerId !== undefined), {
    expected: 'an activity owner ID for Garmin activities only',
  }),
);

export type ExoGarminSettings = typeof ExoGarminSettings.Type;

export const ExoImportSettings = Schema.Struct({
  sourceKind: ExoImportSourceKind,
  historyMonths: Schema.OptionFromNullOr(Schema.Enum(history)),
  garmin: Schema.optionalKey(ExoGarminSettings),
});

export type ExoImportSettings = typeof ExoImportSettings.Type;
