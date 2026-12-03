import { invalidMotion } from './motion-error.tsx';
import type {
  MotionArm,
  MotionBounds,
  MotionClip,
  MotionMoment,
  MotionNote,
  MotionPoint,
  MotionTrack,
  MotionView,
} from './motion-types.ts';
import { motionZoomLevels } from './motion-types.ts';
import { normalizeMotionView } from './motion-view.ts';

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
    width: number | readonly [number, number],
    read: (at: number, row: ReadonlyArray<unknown>) => T,
  ): ReadonlyArray<T> {
    const [minWidth, maxWidth] = typeof width === 'number' ? [width, width] : width;
    const rows = list(value, budget.remaining, 1);
    budget.remaining -= rows.length;
    let previous = Number.NEGATIVE_INFINITY;

    return rows.map((item) => {
      const row = list(item, maxWidth, minWidth);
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
          : series<MotionNote>(track['notes'], [widths.pair, widths.point], (at, row) => {
              const label = text(row[1]);

              if (row.length === widths.pair) {
                return [at, label];
              }

              const pair = list(row[2], widths.pair, widths.pair);

              return [at, label, [number(pair[0]), number(pair[1])]];
            });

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

  const arms = list(data['arms'], limits.arms, 1).map(arm);

  function preset(setting: unknown): MotionView {
    const fields = record(setting);
    const zoom = motionZoomLevels.find((level) => level === fields['zoom']);

    requireValue(fields['zoom'] === undefined || zoom !== undefined, 'Moment zoom must be a listed level.');

    const field = fields['selected'];
    const selected = field === null || field === undefined ? null : record(field);
    const metric = fields['metric'];

    function toggle(name: string, isDefaultOn: boolean): boolean {
      const value = fields[name];

      if (value === undefined) {
        return isDefaultOn;
      }

      if (typeof value !== 'boolean') {
        return invalidMotion('Moment layer settings must be true or false.');
      }

      return value;
    }

    const parsed = normalizeMotionView(
      { arms },
      {
        selected: selected === null ? null : { arm: integer(selected['arm']), id: text(selected['id']) },
        zoom: zoom ?? 1,
        isFollowing: toggle('isFollowing', false),
        showTrails: toggle('showTrails', true),
        showRegions: toggle('showRegions', true),
        ...(metric === undefined ? {} : { metric: text(metric) }),
      },
    );

    requireValue(
      selected === null || parsed.selected !== null,
      'Moment selection must name an existing track and arm.',
    );
    requireValue(
      fields['isFollowing'] !== true || parsed.isFollowing,
      'Following a moment needs an actor and a zoomed camera.',
    );
    requireValue(metric === undefined || parsed.metric === metric, 'Moment metric must name a recorded measure.');

    return parsed;
  }

  const moments = list(data['moments'], limits.moments).map((item): MotionMoment => {
    const moment = record(item);
    const detail = moment['detail'];

    return {
      id: text(moment['id']),
      label: text(moment['label']),
      tick: tick(moment['tick']),
      ...(moment['view'] === undefined ? {} : { view: preset(moment['view']) }),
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
    arms,
    moments,
    source: data['source'],
  };
}
