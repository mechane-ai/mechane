import { compileDeploymentCron, decodeDeploymentSchedule, invalidSchedule } from './deployment-cron.ts';
import type { CompiledDeploymentCron } from './deployment-cron.ts';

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

type WallClock = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly dayOfWeek: number;
};

function wallClockAt(timestampMs: number, formatter: Intl.DateTimeFormat): WallClock {
  const parts = formatter.formatToParts(new Date(timestampMs));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    if (part.type === 'year') {
      year = Number(part.value);
    } else if (part.type === 'month') {
      month = Number(part.value);
    } else if (part.type === 'day') {
      day = Number(part.value);
    } else if (part.type === 'hour') {
      hour = Number(part.value);
    } else if (part.type === 'minute') {
      minute = Number(part.value);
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
  if (previous.hour + 1 < HOURS_PER_DAY) {
    return sameCalendarDate(previous, next) && next.hour === previous.hour + 1;
  }

  if (next.hour !== 0) {
    return false;
  }

  const expectedNextDay = Date.UTC(previous.year, previous.month - 1, previous.day + 1);
  const actualNextDay = Date.UTC(next.year, next.month - 1, next.day);

  return actualNextDay === expectedNextDay;
}

function matchesDay(parsed: CompiledDeploymentCron['fields'], local: WallClock): boolean {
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

  return { year: local.year + 1, month: sortedMonths[0] ?? 1 };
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

export function nextDeploymentOccurrence(schedule: CompiledDeploymentCron | null, afterUtc: Date): Date | null {
  if (schedule === null) {
    return null;
  }

  const { fields: parsed, formatter, sortedMonths, sortedMinutes } = schedule;

  if (!(afterUtc instanceof Date) || !Number.isFinite(afterUtc.getTime())) {
    return invalidSchedule('Invalid reference timestamp');
  }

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
  const schedule = compileDeploymentCron({ expression, timezone });

  return nextDeploymentOccurrence(schedule, afterUtc);
}

export function computeUpcomingRuns(
  expression: string,
  timezone: string,
  ...options: readonly [afterUtc?: Date, count?: number]
): ReadonlyArray<string> {
  const [afterUtc = new Date(), count = DEFAULT_UPCOMING_RUNS_COUNT] = options;
  const schedule = compileDeploymentCron({ expression, timezone });

  if (!Number.isInteger(count) || count < 0 || count > UPCOMING_RUNS_MAX_ITEMS) {
    return invalidSchedule(`Upcoming run count must be between 0 and ${UPCOMING_RUNS_MAX_ITEMS}`);
  }

  const upcoming: Array<string> = [];
  let cursor = afterUtc;

  for (let index = 0; index < count; index += 1) {
    const next = nextDeploymentOccurrence(schedule, cursor);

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
  validate: (value: unknown) => decodeDeploymentSchedule(value)?.declaration ?? null,
  nextOccurrence: nextCronOccurrence,
  upcomingRuns: computeUpcomingRuns,
  jitterSeconds: computeJitterSeconds,
} as const;
