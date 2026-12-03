import type { ChartPoint } from '../chart.tsx';

const SQUARED = 2;

/** Where a mark sits in the plot's drawn pixels. */
export type MarkPosition = { readonly id: string; readonly x: number; readonly y: number };

/**
 * A chart `locate` for marks at known positions: the pointer inspects the nearest one. The `axis` option limits the
 * distance to one direction, for marks a reader scans along a single axis such as the steps of a curve.
 */
export function locateNearest({
  marks,
  width,
  height,
  axis = 'both',
  maxDistance,
}: {
  readonly marks: ReadonlyArray<MarkPosition>;
  /** The size the marks were laid out in. The pointer arrives in rendered pixels and is rescaled to it. */
  readonly width: number;
  readonly height: number;
  /** Largest hit distance in rendered CSS pixels. */
  readonly maxDistance?: number;
  readonly axis?: 'x' | 'y' | 'both' | undefined;
}): (point: ChartPoint) => string | undefined {
  return (point) => {
    const scaleX = point.width / width;
    const scaleY = point.height / height;

    const hit: { distance: number; id: string | undefined } = {
      distance: (maxDistance ?? Number.POSITIVE_INFINITY) ** SQUARED,
      id: undefined,
    };

    for (const mark of marks) {
      const dx = axis === 'y' ? 0 : mark.x * scaleX - point.x;
      const dy = axis === 'x' ? 0 : mark.y * scaleY - point.y;
      const distance = dx * dx + dy * dy;

      if (distance <= hit.distance) {
        hit.distance = distance;
        hit.id = mark.id;
      }
    }

    return hit.id;
  };
}
