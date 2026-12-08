/**
 * Automated browser DOM geometry and editorial-restraint verifier for Mechane Elements apps. Compatible with any
 * Playwright-like `Page` object without adding Playwright as a runtime dependency.
 */

export type VerifyViolationCode =
  | 'full-bleed-alignment'
  | 'detached-query-controls'
  | 'refresh-button-in-toolbar'
  | 'too-many-blocks'
  | 'table-cell-overflow'
  | 'horizontal-overflow';

export type VerifyViolation = {
  readonly code: VerifyViolationCode;
  readonly message: string;
  readonly selector?: string | undefined;
};

export type VerifyReport = { readonly isPassed: boolean; readonly violations: ReadonlyArray<VerifyViolation> };

export type VerifyOptions = {
  /** Maximum top-level content blocks allowed in the active viewport/tab (default: 2). */
  readonly maxBlocks?: number | undefined;
  /** Maximum edge delta in CSS pixels for full-bleed alignment checks (default: 2). */
  readonly edgeTolerancePx?: number | undefined;
};

/** Structural subset of Playwright's `Page` required by `verifyMechanePage`. */
export type VerifyPageLike = {
  readonly evaluate: <Arg, Result>(pageFunction: (arg: Arg) => Result, arg: Arg) => Promise<Result>;
};

type BrowserCheckArgs = {
  readonly maxBlocks: number;
  readonly edgeTolerancePx: number;
  readonly cellOverflowTolerancePx: number;
  readonly snippetLimit: number;
  readonly maxRefreshWords: number;
  readonly forbiddenRefreshWords: ReadonlyArray<string>;
};

const DEFAULT_MAX_BLOCKS = 2;
const DEFAULT_EDGE_TOLERANCE_PX = 2;
const CELL_OVERFLOW_TOLERANCE_PX = 3;
const PREVIEW_MAX_CHARS = 48;
const REFRESH_WORDS_MAX = 2;
const FORBIDDEN_REFRESH_WORDS: ReadonlyArray<string> = ['refresh', 'reload', 'refetch'];

function runDomChecks(args: BrowserCheckArgs): ReadonlyArray<VerifyViolation> {
  const doc = globalThis.document;
  const win = globalThis.window;
  const forbiddenWords: ReadonlySet<string> = new Set(args.forbiddenRefreshWords);

  const horizontalViolations: ReadonlyArray<VerifyViolation> =
    doc.documentElement.scrollWidth > win.innerWidth + 1
      ? [
          {
            code: 'horizontal-overflow',
            message: `Document scrollWidth (${doc.documentElement.scrollWidth}px) exceeds viewport width (${win.innerWidth}px).`,
          },
        ]
      : [];

  const toolbarViolations: ReadonlyArray<VerifyViolation> = Array.from(
    doc.querySelectorAll('[data-mechane-toolbar]'),
  ).flatMap((toolbar) =>
    Array.from(toolbar.querySelectorAll('button, a')).flatMap((control): ReadonlyArray<VerifyViolation> => {
      const label = (control.getAttribute('aria-label') ?? control.textContent).trim();

      const words = label
        .toLowerCase()
        .split(' ')
        .filter((word) => word.length > 0);

      const isForbidden = words.length <= args.maxRefreshWords && forbiddenWords.has(words[0] ?? '');

      if (!isForbidden) {
        return [];
      }

      return [
        {
          code: 'refresh-button-in-toolbar',
          message: `Toolbar contains forbidden Refresh control "${label}". Live reads update automatically; expose Retry only in inline failure states.`,
          selector: '[data-mechane-toolbar]',
        },
      ];
    }),
  );

  const main = doc.querySelector('main') ?? doc.querySelector('[data-page-viewport]');
  const mainRect = main?.getBoundingClientRect();

  const fullBleedViolations: ReadonlyArray<VerifyViolation> =
    main === null || mainRect === undefined
      ? []
      : Array.from(main.querySelectorAll('[data-mechane-bleed="full"]')).flatMap(
          (node): ReadonlyArray<VerifyViolation> => {
            const rect = node.getBoundingClientRect();

            if (rect.width === 0 || rect.height === 0) {
              return [];
            }

            const leftDelta = Math.abs(rect.left - mainRect.left);
            const rightDelta = Math.abs(rect.right - mainRect.right);

            if (leftDelta <= args.edgeTolerancePx && rightDelta <= args.edgeTolerancePx) {
              return [];
            }

            return [
              {
                code: 'full-bleed-alignment',
                message: `Full-bleed element is inset by left=${Math.round(leftDelta)}px, right=${Math.round(rightDelta)}px (tolerance ${args.edgeTolerancePx}px).`,
                selector: '[data-mechane-bleed="full"]',
              },
            ];
          },
        );

  const visibleBlocks =
    main === null
      ? []
      : Array.from(main.querySelectorAll('[data-mechane-block]')).filter((element) => {
          const rect = element.getBoundingClientRect();

          return rect.width > 0 && rect.height > 0;
        });

  const blockViolations: ReadonlyArray<VerifyViolation> =
    visibleBlocks.length > args.maxBlocks
      ? [
          {
            code: 'too-many-blocks',
            message: `Active view renders ${visibleBlocks.length} top-level blocks (max ${args.maxBlocks}). Move additional views into WorkspacePage tabs or separate sidebar routes.`,
          },
        ]
      : [];

  const detachedControlViolations: ReadonlyArray<VerifyViolation> =
    main === null
      ? []
      : Array.from(main.querySelectorAll('[data-mechane-collection-controls]')).flatMap(
          (bar): ReadonlyArray<VerifyViolation> =>
            bar.closest('[data-mechane-collection-header]') === null
              ? [
                  {
                    code: 'detached-query-controls',
                    message:
                      'Collection search/filter controls are detached from a collection title header. Use CollectionPage or CollectionSection.',
                    selector: '[data-mechane-collection-controls]',
                  },
                ]
              : [],
        );

  const cellViolations: ReadonlyArray<VerifyViolation> = Array.from(
    doc.querySelectorAll('[data-mechane-table] tbody tr'),
  ).flatMap((row) => {
    const rowRect = row.getBoundingClientRect();

    if (rowRect.height === 0) {
      return [];
    }

    return Array.from(row.querySelectorAll('td')).flatMap((cell): ReadonlyArray<VerifyViolation> => {
      if (cell.scrollHeight <= cell.clientHeight + args.cellOverflowTolerancePx) {
        return [];
      }

      const snippet = cell.textContent.trim().slice(0, args.snippetLimit);

      return [
        {
          code: 'table-cell-overflow',
          message: `Table cell overflows vertically (scrollHeight=${cell.scrollHeight}px > clientHeight=${cell.clientHeight}px): "${snippet}".`,
          selector: '[data-mechane-table] td',
        },
      ];
    });
  });

  return [
    ...horizontalViolations,
    ...toolbarViolations,
    ...fullBleedViolations,
    ...blockViolations,
    ...detachedControlViolations,
    ...cellViolations,
  ];
}

/** Evaluates live Mechane Elements layout, alignment, density, and toolbar invariants in a rendered browser page. */
export async function verifyMechanePage(page: VerifyPageLike, options?: VerifyOptions): Promise<VerifyReport> {
  const violations = await page.evaluate(runDomChecks, {
    maxBlocks: options?.maxBlocks ?? DEFAULT_MAX_BLOCKS,
    edgeTolerancePx: options?.edgeTolerancePx ?? DEFAULT_EDGE_TOLERANCE_PX,
    cellOverflowTolerancePx: CELL_OVERFLOW_TOLERANCE_PX,
    snippetLimit: PREVIEW_MAX_CHARS,
    maxRefreshWords: REFRESH_WORDS_MAX,
    forbiddenRefreshWords: FORBIDDEN_REFRESH_WORDS,
  });

  return { isPassed: violations.length === 0, violations };
}

/** Formats a verification report into a readable multi-line summary (empty when passed). */
export function formatVerifyReport(report: VerifyReport): string {
  if (report.isPassed) {
    return '';
  }

  const summary = report.violations.map((item) => `- [${item.code}] ${item.message}`).join('\n');

  return `Mechane page verification failed with ${report.violations.length} violation(s):\n${summary}`;
}
