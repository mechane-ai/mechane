const DOUBLE = 2;
const QUADRUPLE = 4;
const OCTUPLE = 8;
export const motionZoomLevels = [1, DOUBLE, QUADRUPLE, OCTUPLE] as const;
export type MotionZoom = (typeof motionZoomLevels)[number];

export type MotionView = {
  readonly selected: { readonly arm: number; readonly id: string } | null;
  readonly zoom: MotionZoom;
  readonly isFollowing: boolean;
  readonly showTrails: boolean;
  readonly showRegions: boolean;
  readonly metric?: string;
};

export type MotionBounds = readonly [number, number, number, number];
export type MotionPoint = readonly [tick: number, horizontal: number, vertical: number];

export type MotionNote = readonly [tick: number, message: string, destination?: readonly [number, number]];

export type MotionTrack = {
  readonly id: string;
  readonly label: string;
  readonly points: ReadonlyArray<MotionPoint>;
  readonly end: number;
  readonly notes?: ReadonlyArray<MotionNote>;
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
  readonly view?: Partial<MotionView>;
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
