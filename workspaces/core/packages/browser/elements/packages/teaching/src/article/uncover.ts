/** The room, in pixels, left between a pinned element and an element moved out from under it. */
const UNCOVER_GAP = 8;

const SCROLLERS: ReadonlySet<string> = new Set(['auto', 'scroll']);

/** The nearest ancestor that scrolls `element` vertically, or the page. */
function scrollerOf(element: Element): Element | null {
  let parent = element.parentElement;

  while (parent !== null) {
    if (SCROLLERS.has(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }

    parent = parent.parentElement;
  }

  return document.scrollingElement;
}

/** Moves a covered target below a pinned figure or contents bar. */
export function uncover(pinned: HTMLElement, target: Element): void {
  if (pinned.contains(target) || !pinned.checkVisibility()) {
    return;
  }

  const pinnedBox = pinned.getBoundingClientRect();
  const box = target.getBoundingClientRect();

  const overlapsHorizontally = box.left < pinnedBox.right && box.right > pinnedBox.left;
  const overlapsVertically = box.top < pinnedBox.bottom && box.bottom > pinnedBox.top;

  if (overlapsHorizontally && overlapsVertically) {
    scrollerOf(target)?.scrollBy({ top: box.top - pinnedBox.bottom - UNCOVER_GAP, behavior: 'instant' });
  }
}
