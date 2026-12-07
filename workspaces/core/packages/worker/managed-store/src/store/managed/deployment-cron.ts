import { ManagedStoreError } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';

const EXPRESSION_MAX_CHARS = 256;
const TIMEZONE_MAX_CHARS = 128;
const CRON_FIELD_COUNT = 5;
const PAIR_LENGTH = 2;
const DECIMAL_RADIX = 10;
const FIELD_MAX_CHARS = 4;

const MINUTE_MIN = 0;
const MINUTE_MAX = 59;
const HOUR_MIN = 0;
const HOUR_MAX = 23;
const DAY_OF_MONTH_MIN = 1;
const DAY_OF_MONTH_MAX = 31;
const MONTH_MIN = 1;
const MONTH_MAX = 12;
const DAY_OF_WEEK_MIN = 0;
const DAY_OF_WEEK_MAX = 7;
const SUNDAY_ALIAS = 7;
const SUNDAY_CANONICAL = 0;

const CRON_CONTROL_CHARACTERS = /[\r\n\0\v\f]/u;
const EXTENDED_CRON_CHARACTERS = /[LW#?]/iu;
const FIELD_SEPARATOR = /[ \t]+/u;
const DIGITS_ONLY = /^[0-9]+$/u;
const TIMEZONE_FORBIDDEN_CHARACTERS = /[\s\p{Cc}]/u;
const FIXED_OFFSET_TIMEZONE = /^[+-]/u;

const ExpressionText = Schema.String.check(Schema.isMaxLength(EXPRESSION_MAX_CHARS));
const TimezoneText = Schema.String.check(Schema.isMaxLength(TIMEZONE_MAX_CHARS));

const DeploymentSchedule = Schema.Struct({
  type: Schema.Literal('cron'),
  expression: ExpressionText,
  timezone: TimezoneText,
});

type ParsedCron = {
  readonly expression: string;
  readonly minutes: ReadonlySet<number>;
  readonly hours: ReadonlySet<number>;
  readonly daysOfMonth: ReadonlySet<number>;
  readonly months: ReadonlySet<number>;
  readonly daysOfWeek: ReadonlySet<number>;
  readonly isDayOfMonthWildcard: boolean;
  readonly isDayOfWeekWildcard: boolean;
};

type DeploymentSchedule = typeof DeploymentSchedule.Type;

type CronFieldDefinition = {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly normalize?: (value: number) => number;
};

function normalizeDayOfWeek(value: number): number {
  if (value === SUNDAY_ALIAS) {
    return SUNDAY_CANONICAL;
  }

  return value;
}

const MINUTE_DEFINITION: Readonly<CronFieldDefinition> = { name: 'minute', min: MINUTE_MIN, max: MINUTE_MAX };
const HOUR_DEFINITION: Readonly<CronFieldDefinition> = { name: 'hour', min: HOUR_MIN, max: HOUR_MAX };

const DAY_OF_MONTH_DEFINITION: Readonly<CronFieldDefinition> = {
  name: 'day-of-month',
  min: DAY_OF_MONTH_MIN,
  max: DAY_OF_MONTH_MAX,
};

const MONTH_DEFINITION: Readonly<CronFieldDefinition> = { name: 'month', min: MONTH_MIN, max: MONTH_MAX };

const DAY_OF_WEEK_DEFINITION: Readonly<CronFieldDefinition> = {
  name: 'day-of-week',
  min: DAY_OF_WEEK_MIN,
  max: DAY_OF_WEEK_MAX,
  normalize: normalizeDayOfWeek,
};

export function invalidSchedule(message: string): never {
  throw new ManagedStoreError(HttpStatusCode.BadRequest, message);
}

function parseIntegerToken(token: string, label: string): number {
  if (token.length === 0 || token.length > FIELD_MAX_CHARS || !DIGITS_ONLY.test(token)) {
    return invalidSchedule(`Invalid cron ${label}: ${token}`);
  }

  return Number.parseInt(token, DECIMAL_RADIX);
}

function parseRangeBounds(
  rangePart: string,
  hasStep: boolean,
  definition: Readonly<CronFieldDefinition>,
): { readonly start: number; readonly end: number } {
  if (rangePart === '*') {
    return { start: definition.min, end: definition.max };
  }

  if (rangePart.includes('-')) {
    const bounds = rangePart.split('-');

    if (bounds.length !== PAIR_LENGTH) {
      return invalidSchedule(`Invalid cron ${definition.name} range: ${rangePart}`);
    }

    const [rawStart = '', rawEnd = ''] = bounds;
    const start = parseIntegerToken(rawStart, definition.name);
    const end = parseIntegerToken(rawEnd, definition.name);

    const isStartOutOfBounds = start < definition.min || start > definition.max;
    const isEndOutOfBounds = end < definition.min || end > definition.max;

    if (isStartOutOfBounds || isEndOutOfBounds || start > end) {
      return invalidSchedule(`Cron ${definition.name} range out of bounds: ${rangePart}`);
    }

    return { start, end };
  }

  const value = parseIntegerToken(rangePart, definition.name);

  if (value < definition.min || value > definition.max) {
    return invalidSchedule(`Cron ${definition.name} value out of bounds: ${rangePart}`);
  }

  if (hasStep) {
    return { start: value, end: definition.max };
  }

  return { start: value, end: value };
}

type SegmentExpansion = {
  readonly start: number;
  readonly end: number;
  readonly step: number;
  readonly normalize: (value: number) => number;
};

function expandSegment(expansion: SegmentExpansion): ReadonlyArray<number> {
  const expanded: Array<number> = [];

  for (let current = expansion.start; current <= expansion.end; current += expansion.step) {
    expanded.push(expansion.normalize(current));
  }

  return expanded;
}

function parseCronSegment(segment: string, definition: Readonly<CronFieldDefinition>): SegmentExpansion {
  if (segment.length === 0) {
    return invalidSchedule(`Empty cron ${definition.name} list item`);
  }

  const slashParts = segment.split('/');

  if (slashParts.length > PAIR_LENGTH) {
    return invalidSchedule(`Invalid cron ${definition.name} step syntax: ${segment}`);
  }

  const rangePart = slashParts[0] ?? '';
  const hasStep = slashParts.length === PAIR_LENGTH;
  let step = 1;

  if (hasStep) {
    step = parseIntegerToken(slashParts[1] ?? '', `${definition.name} step`);

    if (step < 1) {
      return invalidSchedule(`Cron ${definition.name} step must be positive`);
    }
  }

  const { start, end } = parseRangeBounds(rangePart, hasStep, definition);
  const normalize = definition.normalize ?? ((value: number) => value);

  return { start, end, step, normalize };
}

function parseCronField(field: string, definition: Readonly<CronFieldDefinition>): ReadonlySet<number> {
  const expanded = field.split(',').flatMap((segment) => expandSegment(parseCronSegment(segment, definition)));
  const values = new Set(expanded);

  if (values.size === 0) {
    return invalidSchedule(`Cron ${definition.name} field matched no values`);
  }

  return values;
}

function parsePosixCron(expression: string): ParsedCron {
  if (typeof expression !== 'string' || expression.length === 0 || expression.length > EXPRESSION_MAX_CHARS) {
    return invalidSchedule('Invalid cron expression');
  }

  if (!expression.isWellFormed() || CRON_CONTROL_CHARACTERS.test(expression)) {
    return invalidSchedule('Invalid cron expression');
  }

  const trimmed = expression.trim();

  if (trimmed.length === 0) {
    return invalidSchedule('Cron expression must not be empty');
  }

  if (trimmed.startsWith('@')) {
    return invalidSchedule('Predefined cron shortcuts are not supported');
  }

  if (EXTENDED_CRON_CHARACTERS.test(trimmed)) {
    return invalidSchedule('Extended cron syntax characters (L, W, #, ?) are not supported');
  }

  const fields = trimmed.split(FIELD_SEPARATOR);

  if (fields.length !== CRON_FIELD_COUNT) {
    return invalidSchedule('Cron expression must have exactly 5 fields');
  }

  const [minuteField = '', hourField = '', domField = '', monthField = '', dowField = ''] = fields;

  return {
    expression: trimmed,
    minutes: parseCronField(minuteField, MINUTE_DEFINITION),
    hours: parseCronField(hourField, HOUR_DEFINITION),
    daysOfMonth: parseCronField(domField, DAY_OF_MONTH_DEFINITION),
    months: parseCronField(monthField, MONTH_DEFINITION),
    daysOfWeek: parseCronField(dowField, DAY_OF_WEEK_DEFINITION),
    isDayOfMonthWildcard: domField === '*',
    isDayOfWeekWildcard: dowField === '*',
  };
}

function timezoneFormatter(timezone: string): Intl.DateTimeFormat {
  if (typeof timezone !== 'string' || timezone.length === 0 || timezone.length > TIMEZONE_MAX_CHARS) {
    return invalidSchedule('Invalid IANA timezone');
  }

  if (
    !timezone.isWellFormed() ||
    TIMEZONE_FORBIDDEN_CHARACTERS.test(timezone) ||
    FIXED_OFFSET_TIMEZONE.test(timezone)
  ) {
    return invalidSchedule('Invalid IANA timezone');
  }

  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      calendar: 'iso8601',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return invalidSchedule(`Invalid IANA timezone: ${timezone}`);
  }
}

function sortedNumericValues(values: ReadonlySet<number>): ReadonlyArray<number> {
  return [...values].toSorted((left, right) => left - right);
}

export function compileDeploymentCron({ expression, timezone }: Pick<DeploymentSchedule, 'expression' | 'timezone'>) {
  const fields = parsePosixCron(expression);
  const declaration: DeploymentSchedule = { type: 'cron', expression: fields.expression, timezone };

  return {
    declaration,
    fields,
    formatter: timezoneFormatter(timezone),
    sortedMonths: sortedNumericValues(fields.months),
    sortedMinutes: sortedNumericValues(fields.minutes),
  };
}

export type CompiledDeploymentCron = ReturnType<typeof compileDeploymentCron>;

export function decodeDeploymentSchedule(value: unknown): CompiledDeploymentCron | null {
  if (value === null || value === undefined) {
    return null;
  }

  const decoded = Schema.decodeUnknownResult(DeploymentSchedule, { onExcessProperty: 'error' })(value);

  if (decoded._tag === 'Failure') {
    return invalidSchedule('Invalid deployment schedule');
  }

  return compileDeploymentCron(decoded.success);
}
