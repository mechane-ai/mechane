import type { MouseEvent } from 'react';

function targetsCurrentPage(anchor: HTMLAnchorElement): boolean {
  const document = anchor.ownerDocument;
  const target = anchor.getAttribute('target') ?? document.querySelector<HTMLBaseElement>('base[target]')?.target;
  const page = document.defaultView;

  switch (target?.toLowerCase()) {
    case undefined:
    case '':
    case '_self':
      return true;
    case '_parent':
      return page?.parent === page;
    case '_top':
      return page?.top === page;
    default:
      return target === page?.name;
  }
}

/** Whether this anchor activation navigates its own document. Routers may already have called preventDefault. */
export function isCurrentPageClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  const anchor = event.currentTarget;
  const hasCommandModifier = event.metaKey || event.ctrlKey;
  const hasAlternateModifier = event.shiftKey || event.altKey;

  if (event.button !== 0 || hasCommandModifier || hasAlternateModifier) {
    return false;
  }

  return anchor.hasAttribute('href') && !anchor.hasAttribute('download') && targetsCurrentPage(anchor);
}
