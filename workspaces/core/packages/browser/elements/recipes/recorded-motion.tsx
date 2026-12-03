import { MotionFigure, parseMotionClip } from '@mechane-ai/elements/kits/research';
import { useMemo, useState } from 'react';

/**
 * Scrub a recorded simulation or jump to a named observation. Decode bounded JSON once per clip, handle invalid input
 * at the read boundary, and key this recipe by immutable clip ID. A linked essay or application can lift the integer
 * tick into its own state.
 */
export function RecordedMotion({ recording }: { readonly recording: unknown }) {
  const clip = useMemo(() => parseMotionClip(recording), [recording]);
  const [tick, setTick] = useState(clip.first);

  return <MotionFigure clip={clip} tick={tick} onTickChange={setTick} />;
}
