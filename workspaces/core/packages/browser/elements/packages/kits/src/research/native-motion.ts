import { invalidMotion } from './motion-error.tsx';
import type { MotionClip } from './motion-types.ts';

export type NativeMotionMapping = {
  readonly version: 1;
  readonly arm: number;
  readonly firstTick: number;
  readonly lastTick: number;
  readonly secondsPerTick: number;
  readonly startSeconds: HTMLMediaElement['currentTime'];
  readonly clipSha256: string;
  readonly movieSha256: string;
  readonly fps: number;
  readonly ticks: ReadonlyArray<number>;
};

const hexRadix = 16;
const byteDigits = 2;
const halves = 2;
const maximumFrames = 2701;
const digestLength = 64;
const nonHexDigit = /[^a-f0-9]/u;

function fingerprint(value: unknown): string {
  if (typeof value !== 'string' || value.length !== digestLength || nonHexDigit.test(value)) {
    return invalidMotion('Invalid native footage fingerprint.');
  }

  return value;
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : invalidMotion('Expected finite native footage timing.');
}

function integer(value: unknown): number {
  const result = number(value);

  return Number.isSafeInteger(result) ? result : invalidMotion('Expected an integer frame tick or arm.');
}

export function parseNativeMotionMapping(input: unknown, clip: MotionClip): NativeMotionMapping {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return invalidMotion('Expected a native footage mapping.');
  }

  const data: Record<string, unknown> = Object.fromEntries(Object.entries(input));
  const { version, ticks } = data;
  const clipSha256 = fingerprint(data['clipSha256']);
  const movieSha256 = fingerprint(data['movieSha256']);
  const arm = integer(data['arm']);
  const firstTick = integer(data['firstTick']);
  const lastTick = integer(data['lastTick']);
  const fps = number(data['fps']);
  const secondsPerTick = number(data['secondsPerTick']);
  const startSeconds = number(data['startSeconds']);

  if (version !== 1 || arm < 0 || arm >= clip.arms.length) {
    return invalidMotion('Unknown native footage version or recording arm.');
  }

  if (firstTick < clip.first || lastTick > clip.last || lastTick < firstTick) {
    return invalidMotion('Native footage lies outside the recording.');
  }

  if (fps <= 0 || startSeconds < 0 || secondsPerTick <= 0) {
    return invalidMotion('Invalid native footage timing.');
  }

  if (!Array.isArray(ticks) || ticks.length === 0 || ticks.length > maximumFrames) {
    return invalidMotion('Invalid native footage frame count.');
  }

  if (ticks[0] !== firstTick || ticks.at(-1) !== lastTick || !Number.isFinite(startSeconds + ticks.length / fps)) {
    return invalidMotion('Invalid native footage frame range.');
  }

  let previous = firstTick;

  const frames = ticks.map((value: unknown) => {
    const tick = integer(value);

    if (tick < previous || tick > lastTick) {
      return invalidMotion('Native footage ticks must be ordered.');
    }

    previous = tick;

    return tick;
  });

  return {
    version,
    arm,
    firstTick,
    lastTick,
    secondsPerTick,
    startSeconds,
    fps,
    ticks: frames,
    clipSha256,
    movieSha256,
  };
}

export async function motionSha256(blob: Blob): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());

  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(hexRadix).padStart(byteDigits, '0')).join('');
}

export async function verifyNativeMotion(clipBytes: Blob, movie: Blob, mapping: NativeMotionMapping): Promise<void> {
  const [clipDigest, movieDigest] = await Promise.all([motionSha256(clipBytes), motionSha256(movie)]);

  if (clipDigest !== mapping.clipSha256 || movieDigest !== mapping.movieSha256) {
    invalidMotion('Native footage does not match the recording.');
  }
}

/** Seek to the last frame at or before the playhead, including repeated capture ticks. */
export function nativeMotionTime(mapping: NativeMotionMapping, tick: number): number {
  let low = 0;
  let high = mapping.ticks.length;

  while (low + 1 < high) {
    const middle = low + Math.floor((high - low) / halves);

    if ((mapping.ticks[middle] ?? mapping.lastTick) <= tick) {
      low = middle;
    } else {
      high = middle;
    }
  }

  return mapping.startSeconds + low / mapping.fps;
}
