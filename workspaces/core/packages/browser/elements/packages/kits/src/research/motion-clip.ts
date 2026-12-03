import { invalidMotion } from './motion-error.tsx';

export type MotionBounds = readonly [number, number, number, number];
export type MotionPoint = readonly [tick: number, horizontal: number, vertical: number];

export type MotionTrack = {
  readonly id: string;
  readonly label: string;
  readonly points: ReadonlyArray<MotionPoint>;
  readonly end: number;
  readonly notes?: ReadonlyArray<readonly [number, string]>;
};

export type MotionArm = {
  readonly label: string;
  readonly tracks: ReadonlyArray<MotionTrack>;
  readonly regions?: ReadonlyArray<{ readonly label: string; readonly bounds: MotionBounds }>;
  readonly metrics?: ReadonlyArray<{
    readonly label: string;
    readonly values: ReadonlyArray<readonly [number, number]>;
  }>;
};

export type MotionMoment = {
  readonly id: string;
  readonly label: string;
  readonly tick: number;
  readonly detail?: string;
};

export type MotionClip = {
  readonly version: 1;
  readonly title: string;
  readonly first: number;
  readonly last: number;
  readonly hz: number;
  readonly speed: number;
  readonly bounds: MotionBounds;
  readonly arms: ReadonlyArray<MotionArm>;
  readonly moments: ReadonlyArray<MotionMoment>;
  readonly source?: unknown;
};

const limits = {
  text: 4096,
  span: 1e-9,
  rate: 1e9,
  samples: 1_000_000,
  tracks: 4096,
  regions: 64,
  metrics: 64,
  moments: 512,
  arms: 8,
} as const;

const widths = { bounds: 4, point: 3, pair: 2 } as const;

function requireValue(isValid: boolean, reason: string) {
  if (!isValid) {
    invalidMotion(reason);
  }
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalidMotion('Expected a motion record.');
  }

  return Object.fromEntries(Object.entries(value));
}

function list(value: unknown, max: number, min = 0): ReadonlyArray<unknown> {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    return invalidMotion(`Expected between ${min} and ${max} motion items.`);
  }

  return value;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length > limits.text || value.trim().length === 0) {
    return invalidMotion('Expected a nonempty motion label or ID.');
  }

  return value;
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    return invalidMotion('Expected a finite motion value in range.');
  }

  return value;
}

function bounds(value: unknown): MotionBounds {
  const [left, top, right, bottom] = list(value, widths.bounds, widths.bounds);
  const box: MotionBounds = [number(left), number(top), number(right), number(bottom)];

  requireValue(
    box[2] - box[0] >= limits.span && box[3] - box[1] >= limits.span,
    'Motion bounds must increase along both axes.',
  );

  return box;
}

function integer(value: unknown): number {
  const result = number(value);

  requireValue(Number.isSafeInteger(result), 'Motion ticks must be integers.');

  return result;
}

/** Decode JSON once per clip. Hosts limit bytes before parsing, including opaque provenance. */
export function parseMotionClip(input: unknown): MotionClip {
  const data = record(input);

  requireValue(data['version'] === 1, 'Unsupported motion clip version.');

  const first = integer(data['first']);
  const last = integer(data['last']);

  requireValue(last >= first && Number.isSafeInteger(last - first), 'Invalid motion tick range.');

  const hz = number(data['hz']);
  const speed = number(data['speed']);

  requireValue(
    hz > 0 && speed > 0 && hz * speed <= limits.rate,
    'Expected a positive motion tick rate and speed in range.',
  );

  function tick(value: unknown): number {
    const result = integer(value);

    requireValue(result >= first && result <= last, 'Tick outside the motion window.');

    return result;
  }

  const budget: { remaining: number } = { remaining: limits.samples };

  function series<T>(
    value: unknown,
    width: number,
    read: (at: number, row: ReadonlyArray<unknown>) => T,
  ): ReadonlyArray<T> {
    const rows = list(value, budget.remaining, 1);
    budget.remaining -= rows.length;
    let previous = Number.NEGATIVE_INFINITY;

    return rows.map((item) => {
      const row = list(item, width, width);
      const at = tick(row[0]);

      requireValue(at > previous, 'Sample ticks must increase within each series.');

      previous = at;

      return read(at, row);
    });
  }

  function arm(value: unknown): MotionArm {
    const entry = record(value);

    const tracks = list(entry['tracks'], limits.tracks).map((item): MotionTrack => {
      const track = record(item);

      const points = series<MotionPoint>(track['points'], widths.point, (at, row) => [
        at,
        number(row[1]),
        number(row[2]),
      ]);

      const end = tick(track['end']);

      requireValue(end >= (points.at(-1)?.[0] ?? first), 'Track ends before its last sample.');

      const notes =
        track['notes'] === undefined
          ? []
          : series<readonly [number, string]>(track['notes'], widths.pair, (at, row) => [at, text(row[1])]);

      return { id: text(track['id']), label: text(track['label']), points, end, notes };
    });

    const ordered = tracks.toSorted((left, right) =>
      left.id === right.id ? left.end - right.end : left.id > right.id ? 1 : -1,
    );

    requireValue(
      ordered.every((track, index) => {
        const previous = ordered[index - 1];

        if (previous === undefined || previous.id !== track.id) {
          return true;
        }

        return previous.end < (track.points[0]?.[0] ?? first);
      }),
      'Segments of the same track overlap.',
    );

    const regions = list(entry['regions'] === undefined ? [] : entry['regions'], limits.regions).map((item) => {
      const region = record(item);

      return { label: text(region['label']), bounds: bounds(region['bounds']) };
    });

    const metrics = list(entry['metrics'] === undefined ? [] : entry['metrics'], limits.metrics).map((item) => {
      const metric = record(item);

      return {
        label: text(metric['label']),
        values: series<readonly [number, number]>(metric['values'], widths.pair, (at, row) => [at, number(row[1])]),
      };
    });

    return { label: text(entry['label']), tracks, regions, metrics };
  }

  const moments = list(data['moments'], limits.moments).map((item): MotionMoment => {
    const moment = record(item);
    const detail = moment['detail'];

    return {
      id: text(moment['id']),
      label: text(moment['label']),
      tick: tick(moment['tick']),
      ...(detail === undefined ? {} : { detail: text(detail) }),
    };
  });

  requireValue(
    new Set(moments.map((moment) => moment.id)).size === moments.length,
    'Motion moment IDs must be unique.',
  );

  return {
    version: 1,
    title: text(data['title']),
    first,
    last,
    hz,
    speed,
    bounds: bounds(data['bounds']),
    arms: list(data['arms'], limits.arms, 1).map(arm),
    moments,
    source: data['source'],
  };
}
