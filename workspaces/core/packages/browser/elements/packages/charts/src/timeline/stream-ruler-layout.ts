import { addDays, addMonths, addYears, dateFormatter, isoDate } from '@ui-sdk/core/date';
import { formatTime, zoneOffset } from '../figure/figure-format.ts';
import { continuousScale } from '../plot/scale.ts';
import type { NumericDomain } from '../plot/scale.ts';
import { timeTicks } from '../plot/ticks.ts';
import { streamTimeUnit } from './stream-viewport.ts';

const rulerDays = {
  clockLimit: 2,
  dayLimit: 90,
  monthLimit: 1098,
  approximateMonth: 30,
  approximateYear: 365,
} as const;

const MONTH_STRIDES = { month: 1, twoMonths: 2, quarter: 3, halfYear: 6, year: 12 } as const;

const YEAR_STRIDES = {
  year: 1,
  twoYears: 2,
  fiveYears: 5,
  decade: 10,
  twoDecades: 20,
  halfCentury: 50,
  century: 100,
} as const;

const MINIMUM_TICKS = 2;
const HALF = 0.5;
const TICK_SPACING = 72;
const LABEL_INSET = 8;

export type StreamRulerInput = {
  readonly domain: NumericDomain;
  readonly width: number;
  readonly locale: string;
  readonly timeZone: string;
};

type CalendarUnit = 'day' | 'month' | 'year';
type RulerUnit = 'clock' | CalendarUnit;
type RulerTick = { readonly x: number; readonly label: string; readonly time: number };

export type StreamRulerLayout = {
  readonly ticks: ReadonlyArray<RulerTick>;
  readonly groups: ReadonlyArray<RulerTick>;
  readonly zone: string;
  readonly width: number;
  readonly timeZone: string;
};

function rulerUnit(span: number): RulerUnit {
  if (span <= rulerDays.clockLimit * streamTimeUnit.day) {
    return 'clock';
  }

  if (span <= rulerDays.dayLimit * streamTimeUnit.day) {
    return 'day';
  }

  return span < rulerDays.monthLimit * streamTimeUnit.day ? 'month' : 'year';
}

const upperUnits = { clock: 'day', day: 'month', month: 'year' } as const;

const upperFormats = {
  clock: { weekday: 'short', month: 'short', day: 'numeric' },
  day: { month: 'long', year: 'numeric' },
  month: { year: 'numeric' },
} as const;

type CalendarBoundariesInput = {
  readonly domain: NumericDomain;
  readonly timeZone: string;
  readonly unit: CalendarUnit;
  readonly stride: number;
};

// Walk civil boundaries so months land on the first and local midnights stay put across clock changes.
function* calendarBoundaries({ domain, timeZone, unit, stride }: CalendarBoundariesInput): Generator<number> {
  const [start, end] = domain;

  const formatter = dateFormatter('en-US', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
  });

  const parts = formatter.formatToParts(start);

  function field(name: 'year' | 'month' | 'day'): number {
    return Number(parts.find((part) => part.type === name)?.value);
  }

  const year = field('year');
  const monthIndex = field('month') - 1;
  const firstMonth = unit === 'month' ? monthIndex - (monthIndex % stride) : monthIndex;
  const firstYear = unit === 'year' ? year - (year % stride) : year;
  const firstDate = isoDate(firstYear, unit === 'year' ? 1 : firstMonth + 1, unit === 'day' ? field('day') : 1);

  if (firstDate === undefined) {
    return;
  }

  const advance = { day: addDays, month: addMonths, year: addYears }[unit];

  for (let boundary = firstDate; ;) {
    const wall = Date.parse(boundary);
    const first = wall - zoneOffset(wall, timeZone);
    const correction = wall - zoneOffset(first, timeZone);
    // Some zones skip midnight entirely. The later instant is the first valid one on that date.
    const actual = correction + zoneOffset(correction, timeZone) === wall ? correction : Math.max(first, correction);

    if (actual > end) {
      break;
    }

    if (actual >= start) {
      yield actual;
    }

    const next = advance(boundary, stride);

    if (next === boundary) {
      break;
    }

    boundary = next;
  }
}

export function layoutStreamRuler({ domain, width, locale, timeZone }: StreamRulerInput): StreamRulerLayout {
  const [start, end] = domain;
  const span = end - start;
  const count = Math.max(MINIMUM_TICKS, Math.floor(width / TICK_SPACING));
  const unit = rulerUnit(span);
  const scale = continuousScale({ domain, range: [0, width] });

  function format(time: number, options: Intl.DateTimeFormatOptions): string {
    return formatTime({ timestamp: time, locale, format: { ...options, timeZone } });
  }

  function offset(time: number): number {
    return zoneOffset(time, timeZone);
  }

  function tickTimes(): ReadonlyArray<number> {
    switch (unit) {
      case 'clock':
      case 'day': {
        const minimumStep = unit === 'clock' ? streamTimeUnit.minute : streamTimeUnit.day;

        return timeTicks({ domain, count: Math.min(count, span / minimumStep), zoneOffset: offset });
      }
      case 'month':
      case 'year':
        break;
    }

    const ideal =
      span / count / ((unit === 'month' ? rulerDays.approximateMonth : rulerDays.approximateYear) * streamTimeUnit.day);

    const steps = Object.values(unit === 'month' ? MONTH_STRIDES : YEAR_STRIDES);
    const stride = steps.find((step) => step >= ideal) ?? Math.ceil(ideal);

    return Array.from(calendarBoundaries({ domain, timeZone, unit, stride }));
  }

  const times = tickTimes();
  const seen = new Set<string>();
  const repeats = new Set<string>();

  const candidates = times.map((time) => {
    function tickLabel(): string {
      switch (unit) {
        case 'clock':
          return format(
            time,
            (time + offset(time)) % streamTimeUnit.hour === 0
              ? { hour: 'numeric' }
              : { hour: 'numeric', minute: '2-digit' },
          );
        case 'day':
          return format(time, { day: 'numeric' });
        case 'month':
          return format(time, { month: 'short' });
        case 'year':
          return format(time, { year: 'numeric' });
      }
    }

    const label = tickLabel();
    const key = unit === 'clock' ? String(time + offset(time)) : '';

    if (key !== '' && seen.has(key)) {
      repeats.add(key);
    }

    seen.add(key);

    return { time, x: scale.position(time), label, key };
  });

  const ticks = candidates.map(({ time, x, label, key }) => ({
    time,
    x,
    label: repeats.has(key) ? format(time, { hour: 'numeric', minute: '2-digit', timeZoneName: 'shortOffset' }) : label,
  }));

  const groupTimes =
    unit === 'year' ? [] : [start, ...calendarBoundaries({ domain, timeZone, unit: upperUnits[unit], stride: 1 })];

  const groups =
    unit === 'year'
      ? []
      : Array.from(new Set(groupTimes), (time) => ({
          time,
          x: scale.position(time),
          label: format(time, upperFormats[unit]),
        }));

  const zone =
    new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'shortGeneric' })
      .formatToParts(start)
      .find((part) => part.type === 'timeZoneName')?.value ?? timeZone;

  return { ticks, groups, zone, timeZone, width };
}

type LabelRow = {
  readonly ticks: ReadonlyArray<RulerTick>;
  readonly width: number;
  readonly measure: (label: string) => number;
  readonly align: 'group' | 'tick';
};

export function placeRulerLabels({ ticks, width, measure, align }: LabelRow): ReadonlyArray<RulerTick> {
  const cursor = { right: -LABEL_INSET };

  return ticks.flatMap((tick, index) => {
    const measured = measure(tick.label);

    const x =
      align === 'group'
        ? tick.x + LABEL_INSET
        : Math.max(LABEL_INSET, Math.min(width - LABEL_INSET - measured, tick.x - measured * HALF));

    const limit = align === 'group' ? Math.min(width, ticks[index + 1]?.x ?? width) : width;

    if (x < cursor.right + LABEL_INSET || x + measured > limit - LABEL_INSET) {
      return [];
    }

    cursor.right = x + measured;

    return [{ ...tick, x }];
  });
}
