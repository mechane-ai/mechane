import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { NumericDomain } from '../plot/scale.ts';
import {
  fitStreamWindow,
  latestStreamWindow,
  streamScrollGeometry,
  streamWindowAtScroll,
  zoomStreamWindow,
} from './stream-viewport.ts';

const MIDPOINT = 0.5;
const SCROLL_PIXEL_TOLERANCE = 0.75;
const WHEEL_LINE_PIXELS = 16;
const WHEEL_ZOOM_DISTANCE = 220;
const gestureEvents = ['gesturestart', 'gesturechange', 'gestureend'] as const;

type View = { readonly window: NumericDomain; readonly isNativeScroll?: boolean };

function centeredWindow(time: number, span: number): NumericDomain {
  return [time - span * MIDPOINT, time + span * MIDPOINT];
}

function bindTimelineZoom(element: HTMLDivElement, zoom: (factor: number, anchor: number) => void) {
  let gestureScale = 1;
  let isGesture = false;

  function anchor(clientX: number): number {
    return Math.max(0, Math.min(1, (clientX - element.getBoundingClientRect().left) / element.clientWidth));
  }

  function wheel(event: WheelEvent) {
    if (!(event.ctrlKey || event.metaKey) || !event.cancelable) {
      return;
    }

    event.preventDefault();

    if (isGesture) {
      return;
    }

    const units =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? WHEEL_LINE_PIXELS
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? element.clientHeight
          : 1;

    zoom(Math.exp(Math.max(-1, Math.min(1, (event.deltaY * units) / WHEEL_ZOOM_DISTANCE))), anchor(event.clientX));
  }

  // WebKit supplies a cumulative trackpad gesture scale; Chromium supplies modified wheel deltas.
  function gesture(event: Event) {
    if (!matchMedia('(any-pointer: fine)').matches) {
      return;
    }

    if (!('scale' in event) || typeof event.scale !== 'number' || event.scale <= 0) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    if (event.type === 'gesturestart') {
      isGesture = true;
    } else if (event.type === 'gesturechange' && isGesture) {
      const fraction = 'clientX' in event && typeof event.clientX === 'number' ? anchor(event.clientX) : MIDPOINT;

      zoom(gestureScale / event.scale, fraction);
    } else if (event.type === 'gestureend') {
      isGesture = false;
    }

    gestureScale = event.scale;
  }

  element.addEventListener('wheel', wheel, { passive: false });

  for (const type of gestureEvents) {
    element.addEventListener(type, gesture, { passive: false });
  }

  return () => {
    element.removeEventListener('wheel', wheel);

    for (const type of gestureEvents) {
      element.removeEventListener(type, gesture);
    }
  };
}

export function useStreamWindow({
  viewport,
  data,
  focusTime,
  restored,
}: {
  readonly viewport: RefObject<HTMLDivElement | null>;
  readonly data: NumericDomain;
  readonly focusTime: number | undefined;
  readonly restored: NumericDomain | undefined;
}) {
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<View>();
  const railElement = useRef<HTMLDivElement>(null);
  const needsPosition = useRef(true);
  const latest = latestStreamWindow(data);

  const initial = restored ?? (focusTime === undefined ? latest : centeredWindow(focusTime, latest[1] - latest[0]));

  const window = view?.window ?? initial;
  const span = window[1] - window[0];
  const rail = streamScrollGeometry(data, window, width);

  useLayoutEffect(() => {
    const root = viewport.current;

    if (root === null) {
      return;
    }

    const element = root;

    function measure() {
      setWidth(element.clientWidth);
    }

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(root);

    return () => observer.disconnect();
  }, [viewport]);

  const previousRail = useRef<typeof rail | undefined>(undefined);

  useLayoutEffect(() => {
    const previous = previousRail.current;
    previousRail.current = rail;
    const root = viewport.current;

    if (root === null || width === 0) {
      return;
    }

    // Momentum can advance past a React render. Only reposition native scroll for an explicit window or new rail.
    const isSameOrigin = previous?.domain[0] === rail.domain[0] && previous.domain[1] === rail.domain[1];

    const isRetainedScroll = view?.isNativeScroll === true && !needsPosition.current;

    if (isRetainedScroll && isSameOrigin && previous.width === rail.width) {
      return;
    }

    const element = root;

    function position() {
      if (Math.abs(element.scrollWidth - rail.width) > 1) {
        return false;
      }

      needsPosition.current = false;

      if (Math.abs(element.scrollLeft - rail.scrollLeft) > SCROLL_PIXEL_TOLERANCE) {
        element.scrollLeft = rail.scrollLeft;
      }

      return true;
    }

    needsPosition.current = true;

    if (position() || railElement.current === null) {
      return;
    }

    // A routed view may measure at its final width before its overflowing rail participates in layout.
    const observer = new ResizeObserver(position);

    observer.observe(railElement.current);

    return () => observer.disconnect();
  }, [rail, view, viewport, width]);

  function readScroll(left: number) {
    if (needsPosition.current) {
      return;
    }

    if (width > 0 && Math.abs(left - rail.scrollLeft) > SCROLL_PIXEL_TOLERANCE) {
      setView({ window: streamWindowAtScroll(rail, width, left), isNativeScroll: true });
    }
  }

  function zoom(factor: number, fraction = MIDPOINT) {
    setView((current) => {
      const before = current?.window ?? initial;

      return { window: zoomStreamWindow(before, (before[1] - before[0]) * factor, fraction) };
    });
  }

  const zoomRef = useRef(zoom);

  useLayoutEffect(() => {
    zoomRef.current = zoom;
  });

  useLayoutEffect(() => {
    const root = viewport.current;

    if (root === null) {
      return;
    }

    const element = root;

    return bindTimelineZoom(element, (factor, anchor) => zoomRef.current(factor, anchor));
  }, [viewport]);

  return {
    window,
    width,
    rail,
    span,
    railElement,
    readScroll,
    zoom,
    hold: () => setView((current) => current ?? { window }),
    hasLatest: data[1] >= window[0] && data[1] <= window[1],
    reveal: (time: number) => setView({ window: centeredWindow(time, span) }),
    latest: () => setView({ window: latestStreamWindow(data, span) }),
    fit: () => setView({ window: fitStreamWindow(data) }),
    setSpan: (value: number) => setView({ window: zoomStreamWindow(window, value, MIDPOINT) }),
  };
}
