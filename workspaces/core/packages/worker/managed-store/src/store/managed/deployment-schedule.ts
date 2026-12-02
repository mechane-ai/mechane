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

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
const MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
const MS_PER_DAY = HOURS_PER_DAY * MS_PER_HOUR;
const DAYS_PER_LEAP_YEAR = 366;
const SEARCH_SPAN_YEARS = 5;
const SEARCH_MAX_MS = SEARCH_SPAN_YEARS * DAYS_PER_LEAP_YEAR * MS_PER_DAY;
const DAYLIGHT_SAVING_MARGIN_HOURS = 2;
const DAYLIGHT_SAVING_JUMP_MARGIN_MS = DAYLIGHT_SAVING_MARGIN_HOURS * MS_PER_HOUR;
const FALLBACK_HALF_HOUR_MINUTES = 30;
const FALLBACK_FULL_HOUR_MINUTES = 60;
const FALLBACK_HALF_HOUR_MS = FALLBACK_HALF_HOUR_MINUTES * MS_PER_MINUTE;
const FALLBACK_FULL_HOUR_MS = FALLBACK_FULL_HOUR_MINUTES * MS_PER_MINUTE;
const DAYLIGHT_SAVING_FALLBACK_OFFSETS_MS: ReadonlyArray<number> = [FALLBACK_HALF_HOUR_MS, FALLBACK_FULL_HOUR_MS];
const BINARY_SEARCH_DIVISOR = 2;
const DEFAULT_UPCOMING_RUNS_COUNT = 5;
const UPCOMING_RUNS_MAX_ITEMS = 100;

const JITTER_HASH_SEED = 5381;
const JITTER_HASH_MULTIPLIER = 131;
const JITTER_HASH_MODULUS = 2_147_483_647;
const JITTER_FRACTION = 0.15;
const JITTER_MIN_SECONDS = 5;
const JITTER_MAX_SECONDS = 540;

const CRON_CONTROL_CHARACTERS = /[\r\n\0\v\f]/u;
const EXTENDED_CRON_CHARACTERS = /[LW#?]/iu;
const FIELD_SEPARATOR = /[ \t]+/u;
const DIGITS_ONLY = /^[0-9]+$/u;
const TIMEZONE_FORBIDDEN_CHARACTERS = /[\s\p{Cc}]/u;
const FIXED_OFFSET_TIMEZONE = /^[+-]/u;

const ExpressionText = Schema.String.check(Schema.isMaxLength(EXPRESSION_MAX_CHARS));
const TimezoneText = Schema.String.check(Schema.isMaxLength(TIMEZONE_MAX_CHARS));

const DeploymentScheduleSchema = Schema.Struct({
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

export type DeploymentScheduleInput = { readonly type: 'cron'; readonly expression: string; readonly timezone: string };

type CronFieldDefinition = {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly normalize?: (value: number) => number;
};

type WallClock = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly dayOfWeek: number;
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

function invalidSchedule(message: string): never {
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

function buildWallClockFormatter(timezone: string): Intl.DateTimeFormat {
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

function validateIanaTimezone(timezone: string): string {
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

  buildWallClockFormatter(timezone);

  return timezone;
}

export function validateDeploymentSchedule(value: unknown): DeploymentScheduleInput | null {
  if (value === null || value === undefined) {
    return null;
  }

  const decoded = Schema.decodeUnknownResult(DeploymentScheduleSchema, { onExcessProperty: 'error' })(value);

  if (decoded._tag === 'Failure') {
    return invalidSchedule('Invalid deployment schedule');
  }

  const parsed = parsePosixCron(decoded.success.expression);
  const timezone = validateIanaTimezone(decoded.success.timezone);

  return { type: 'cron', expression: parsed.expression, timezone };
}

function wallClockAt(timestampMs: number, formatter: Intl.DateTimeFormat): WallClock {
  const parts = formatter.formatToParts(new Date(timestampMs));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    if (part.type === 'year') {
      year = Number.parseInt(part.value, DECIMAL_RADIX);
    } else if (part.type === 'month') {
      month = Number.parseInt(part.value, DECIMAL_RADIX);
    } else if (part.type === 'day') {
      day = Number.parseInt(part.value, DECIMAL_RADIX);
    } else if (part.type === 'hour') {
      hour = Number.parseInt(part.value, DECIMAL_RADIX);
    } else if (part.type === 'minute') {
      minute = Number.parseInt(part.value, DECIMAL_RADIX);
    }
  }

  if (hour === HOURS_PER_DAY) {
    hour = 0;
  }

  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return { year, month, day, hour, minute, dayOfWeek };
}

function sameCalendarDate(left: WallClock, right: WallClock): boolean {
  return left.year === right.year && left.month === right.month && left.day === right.day;
}

function sameWallClock(left: WallClock, right: WallClock): boolean {
  return sameCalendarDate(left, right) && left.hour === right.hour && left.minute === right.minute;
}

function isImmediatelyNextHour(previous: WallClock, next: WallClock): boolean {
  if (previous.hour < HOUR_MAX) {
    return sameCalendarDate(previous, next) && next.hour === previous.hour + 1;
  }

  if (next.hour !== 0) {
    return false;
  }

  const expectedNextDay = Date.UTC(previous.year, previous.month - 1, previous.day + 1);
  const actualNextDay = Date.UTC(next.year, next.month - 1, next.day);

  return actualNextDay === expectedNextDay;
}

function matchesDay(parsed: ParsedCron, local: WallClock): boolean {
  if (parsed.isDayOfMonthWildcard && parsed.isDayOfWeekWildcard) {
    return true;
  }

  if (parsed.isDayOfMonthWildcard) {
    return parsed.daysOfWeek.has(local.dayOfWeek);
  }

  if (parsed.isDayOfWeekWildcard) {
    return parsed.daysOfMonth.has(local.day);
  }

  return parsed.daysOfMonth.has(local.day) || parsed.daysOfWeek.has(local.dayOfWeek);
}

function isFallbackDuplicate(timestampMs: number, local: WallClock, formatter: Intl.DateTimeFormat): boolean {
  for (const offsetMs of DAYLIGHT_SAVING_FALLBACK_OFFSETS_MS) {
    if (sameWallClock(wallClockAt(timestampMs - offsetMs, formatter), local)) {
      return true;
    }
  }

  return false;
}

function binarySearchFirstMinute(
  bounds: { readonly lowMs: number; readonly highMs: number },
  predicate: (timestampMs: number) => boolean,
): number {
  let lowMinute = Math.floor(bounds.lowMs / MS_PER_MINUTE);
  let highMinute = Math.floor(bounds.highMs / MS_PER_MINUTE);

  while (highMinute - lowMinute > 1) {
    const midMinute = lowMinute + Math.floor((highMinute - lowMinute) / BINARY_SEARCH_DIVISOR);

    if (predicate(midMinute * MS_PER_MINUTE)) {
      highMinute = midMinute;
    } else {
      lowMinute = midMinute;
    }
  }

  return highMinute * MS_PER_MINUTE;
}

function findFirstMinuteMatching(
  range: { readonly startMs: number; readonly limitMs: number },
  predicate: (timestampMs: number) => boolean,
): number | null {
  let stepMs = MS_PER_HOUR;
  let highMs = range.startMs + stepMs;

  while (highMs < range.limitMs && !predicate(highMs)) {
    stepMs *= BINARY_SEARCH_DIVISOR;
    highMs = range.startMs + stepMs;
  }

  const clampedHighMs = Math.min(highMs, range.limitMs);

  if (!predicate(clampedHighMs)) {
    return null;
  }

  return binarySearchFirstMinute({ lowMs: range.startMs, highMs: clampedHighMs }, predicate);
}

function compareYearMonth(clock: WallClock, target: { readonly year: number; readonly month: number }): number {
  if (clock.year !== target.year) {
    return clock.year - target.year;
  }

  return clock.month - target.month;
}

function nextMatchingYearMonth(
  local: WallClock,
  sortedMonths: ReadonlyArray<number>,
): { readonly year: number; readonly month: number } {
  for (const month of sortedMonths) {
    if (month > local.month) {
      return { year: local.year, month };
    }
  }

  return { year: local.year + 1, month: sortedMonths[0] ?? MONTH_MIN };
}

function localOffsetMs(timestampMs: number, local: WallClock): number {
  const localAsUtcMs = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);

  return localAsUtcMs - timestampMs;
}

type JumpContext = {
  readonly cursorMs: number;
  readonly limitMs: number;
  readonly local: WallClock;
  readonly formatter: Intl.DateTimeFormat;
};

function advanceToMatchingMonth(context: JumpContext, sortedMonths: ReadonlyArray<number>): number | null {
  const target = nextMatchingYearMonth(context.local, sortedMonths);
  const offsetMs = localOffsetMs(context.cursorMs, context.local);
  const targetStartAsUtc = Date.UTC(target.year, target.month - 1, 1, 0, 0);

  const approxMs =
    Math.floor((targetStartAsUtc - offsetMs - DAYLIGHT_SAVING_JUMP_MARGIN_MS) / MS_PER_MINUTE) * MS_PER_MINUTE;

  if (approxMs > context.cursorMs && approxMs <= context.limitMs) {
    const probe = wallClockAt(approxMs, context.formatter);

    if (compareYearMonth(probe, target) < 0) {
      return approxMs;
    }
  }

  return findFirstMinuteMatching(
    { startMs: context.cursorMs, limitMs: context.limitMs },
    (timestampMs) => compareYearMonth(wallClockAt(timestampMs, context.formatter), target) >= 0,
  );
}

function advanceToNextDay(context: JumpContext): number | null {
  const offsetMs = localOffsetMs(context.cursorMs, context.local);
  const nextDayAsUtc = Date.UTC(context.local.year, context.local.month - 1, context.local.day + 1, 0, 0);

  const approxMs =
    Math.floor((nextDayAsUtc - offsetMs - DAYLIGHT_SAVING_JUMP_MARGIN_MS) / MS_PER_MINUTE) * MS_PER_MINUTE;

  if (approxMs > context.cursorMs && approxMs <= context.limitMs) {
    const probe = wallClockAt(approxMs, context.formatter);

    if (sameCalendarDate(probe, context.local)) {
      return approxMs;
    }
  }

  return findFirstMinuteMatching(
    { startMs: context.cursorMs, limitMs: context.limitMs },
    (timestampMs) => !sameCalendarDate(wallClockAt(timestampMs, context.formatter), context.local),
  );
}

function advancePastHour(context: JumpContext): number {
  const minutesRemaining = MINUTES_PER_HOUR - context.local.minute;
  const candidateMs = context.cursorMs + minutesRemaining * MS_PER_MINUTE;
  const probe = wallClockAt(candidateMs, context.formatter);

  if (sameCalendarDate(probe, context.local) && probe.hour === context.local.hour) {
    return candidateMs;
  }

  if (probe.minute === 0 && isImmediatelyNextHour(context.local, probe)) {
    return candidateMs;
  }

  return binarySearchFirstMinute({ lowMs: context.cursorMs, highMs: candidateMs }, (timestampMs) => {
    const current = wallClockAt(timestampMs, context.formatter);

    return !sameCalendarDate(current, context.local) || current.hour !== context.local.hour;
  });
}

function advanceToNextMinute(context: JumpContext, sortedMinutes: ReadonlyArray<number>): number {
  const nextMinute = sortedMinutes.find((minute) => minute > context.local.minute);
  let deltaMinutes = MINUTES_PER_HOUR - context.local.minute;

  if (nextMinute !== undefined) {
    deltaMinutes = nextMinute - context.local.minute;
  }

  const candidateMs = context.cursorMs + deltaMinutes * MS_PER_MINUTE;
  const probe = wallClockAt(candidateMs, context.formatter);

  const isSameHour = sameCalendarDate(probe, context.local) && probe.hour === context.local.hour;

  if (nextMinute !== undefined && isSameHour && probe.minute === nextMinute) {
    return candidateMs;
  }

  if (nextMinute === undefined && probe.minute === 0 && isImmediatelyNextHour(context.local, probe)) {
    return candidateMs;
  }

  return context.cursorMs + MS_PER_MINUTE;
}

function sortedNumericValues(values: ReadonlySet<number>): ReadonlyArray<number> {
  return [...values].toSorted((left, right) => left - right);
}

function nextCronOccurrenceWithFormatter(
  parsed: ParsedCron,
  formatter: Intl.DateTimeFormat,
  afterUtc: Date,
): Date | null {
  if (!(afterUtc instanceof Date) || !Number.isFinite(afterUtc.getTime())) {
    return invalidSchedule('Invalid reference timestamp');
  }

  const sortedMonths = sortedNumericValues(parsed.months);
  const sortedMinutes = sortedNumericValues(parsed.minutes);
  const startMs = Math.floor(afterUtc.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE + MS_PER_MINUTE;
  const limitMs = startMs + SEARCH_MAX_MS;
  let cursorMs = startMs;

  while (cursorMs <= limitMs) {
    const local = wallClockAt(cursorMs, formatter);
    const jump: JumpContext = { cursorMs, limitMs, local, formatter };

    if (!parsed.months.has(local.month)) {
      const nextMonthMs = advanceToMatchingMonth(jump, sortedMonths);

      if (nextMonthMs === null) {
        return null;
      }

      cursorMs = nextMonthMs;
    } else if (!matchesDay(parsed, local)) {
      const nextDayMs = advanceToNextDay(jump);

      if (nextDayMs === null) {
        return null;
      }

      cursorMs = nextDayMs;
    } else if (!parsed.hours.has(local.hour)) {
      cursorMs = advancePastHour(jump);
    } else if (!parsed.minutes.has(local.minute)) {
      cursorMs = advanceToNextMinute(jump, sortedMinutes);
    } else if (isFallbackDuplicate(cursorMs, local, formatter)) {
      cursorMs += MS_PER_MINUTE;
    } else {
      return new Date(cursorMs);
    }
  }

  return null;
}

export function nextCronOccurrence(expression: string, timezone: string, afterUtc: Date): Date | null {
  const parsed = parsePosixCron(expression);
  const validTimezone = validateIanaTimezone(timezone);
  const formatter = buildWallClockFormatter(validTimezone);

  return nextCronOccurrenceWithFormatter(parsed, formatter, afterUtc);
}

export function computeUpcomingRuns(
  expression: string,
  timezone: string,
  ...options: readonly [afterUtc?: Date, count?: number]
): ReadonlyArray<string> {
  const [afterUtc = new Date(), count = DEFAULT_UPCOMING_RUNS_COUNT] = options;
  const parsed = parsePosixCron(expression);
  const validTimezone = validateIanaTimezone(timezone);
  const formatter = buildWallClockFormatter(validTimezone);

  if (!Number.isInteger(count) || count < 0 || count > UPCOMING_RUNS_MAX_ITEMS) {
    return invalidSchedule(`Upcoming run count must be between 0 and ${UPCOMING_RUNS_MAX_ITEMS}`);
  }

  const upcoming: Array<string> = [];
  let cursor = afterUtc;

  for (let index = 0; index < count; index += 1) {
    const next = nextCronOccurrenceWithFormatter(parsed, formatter, cursor);

    if (next === null) {
      break;
    }

    upcoming.push(next.toISOString());

    cursor = next;
  }

  return upcoming;
}

type DeploymentOccurrence = {
  readonly deploymentId: string;
  readonly scheduledAt: Date;
  readonly nextOccurrence: Date | null;
};

export function computeJitterSeconds({ deploymentId, scheduledAt, nextOccurrence }: DeploymentOccurrence): number {
  // A schedule with no second occurrence in the cron search horizon already exceeds the maximum window.
  const intervalSeconds = ((nextOccurrence?.getTime() ?? Infinity) - scheduledAt.getTime()) / MS_PER_SECOND;

  const upper = Math.max(
    JITTER_MIN_SECONDS,
    Math.min(JITTER_MAX_SECONDS, Math.floor(intervalSeconds * JITTER_FRACTION)),
  );

  let hash = JITTER_HASH_SEED;

  for (const character of `${deploymentId}/${scheduledAt.toISOString()}`) {
    const codePoint = character.codePointAt(0) ?? 0;

    hash = (hash * JITTER_HASH_MULTIPLIER + codePoint) % JITTER_HASH_MODULUS;
  }

  return JITTER_MIN_SECONDS + (hash % (upper - JITTER_MIN_SECONDS + 1));
}

export const deploymentSchedule = {
  validate: validateDeploymentSchedule,
  nextOccurrence: nextCronOccurrence,
  upcomingRuns: computeUpcomingRuns,
  jitterSeconds: computeJitterSeconds,
} as const;
