/**
 * Automated DOM geometry and editorial-restraint verifier for Mechane Elements apps. Ships both:
 *
 * - `verifyMechaneDocument(root?, options?)` for synchronous Vitest / JSDOM / Testing Library tests
 * - `verifyMechanePage(page, options?)` for Playwright browser geometry verification
 */

export type VerifyViolationCode =
  | 'full-bleed-alignment'
  | 'table-in-inset-bleed'
  | 'chart-in-full-bleed'
  | 'detached-query-controls'
  | 'refresh-button-in-toolbar'
  | 'too-many-blocks'
  | 'segmented-control-overcrowded'
  | 'table-cell-overflow'
  | 'horizontal-overflow';

export type VerifyViolation = {
  readonly code: VerifyViolationCode;
  readonly message: string;
  readonly selector?: string | undefined;
};

export type VerifyReport = { readonly isPassed: boolean; readonly violations: ReadonlyArray<VerifyViolation> };

export type VerifyOptions = {
  /** Maximum outermost content blocks allowed in the active viewport/tab (default: 2). */
  readonly maxBlocks?: number | undefined;
  /** Maximum edge delta in CSS pixels for full-bleed alignment checks (default: 2). */
  readonly edgeTolerancePx?: number | undefined;
  /** Maximum options allowed in one SegmentedControl radiogroup (default: 4). */
  readonly maxSegmentedOptions?: number | undefined;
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
  readonly refreshWordsMax: number;
  readonly segmentedOptionsMax: number;
  readonly forbiddenRefreshWords: ReadonlyArray<string>;
  readonly isLayoutCheck: boolean;
  readonly root?: ParentNode | undefined;
};

const DEFAULT_MAX_BLOCKS = 2;
const DEFAULT_EDGE_TOLERANCE_PX = 2;
const DEFAULT_SEGMENTED_OPTIONS_MAX = 4;
const CELL_OVERFLOW_TOLERANCE_PX = 3;
const PREVIEW_MAX_CHARS = 48;
const REFRESH_WORDS_MAX = 2;
const FORBIDDEN_REFRESH_WORDS: ReadonlyArray<string> = ['refresh', 'reload', 'refetch'];

function runDomChecks(args: BrowserCheckArgs): ReadonlyArray<VerifyViolation> {
  const root: ParentNode = args.root ?? globalThis.document;
  const doc = globalThis.document;
  const win = globalThis.window;
  const forbiddenWords: ReadonlySet<string> = new Set(args.forbiddenRefreshWords);

  const horizontalViolations: ReadonlyArray<VerifyViolation> =
    args.isLayoutCheck && doc.documentElement.scrollWidth > win.innerWidth + 1
      ? [
          {
            code: 'horizontal-overflow',
            message: `Document scrollWidth (${doc.documentElement.scrollWidth}px) exceeds viewport width (${win.innerWidth}px).`,
          },
        ]
      : [];

  const toolbarViolations: ReadonlyArray<VerifyViolation> = Array.from(
    root.querySelectorAll('[data-mechane-toolbar]'),
  ).flatMap((toolbar) =>
    Array.from(toolbar.querySelectorAll('button, a')).flatMap((control): ReadonlyArray<VerifyViolation> => {
      const label = (control.getAttribute('aria-label') ?? control.getAttribute('title') ?? control.textContent).trim();

      const words = label
        .toLowerCase()
        .split(/\s+/)
        .filter((word) => word.length > 0);

      const isForbidden = words.length <= args.refreshWordsMax && forbiddenWords.has(words[0] ?? '');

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

  const mainElement = root.querySelector('main') ?? root.querySelector('[data-page-viewport]');
  const scopeRoot: ParentNode | null = mainElement ?? (args.isLayoutCheck ? null : root);
  const mainRect = mainElement?.getBoundingClientRect();

  const fullBleedViolations: ReadonlyArray<VerifyViolation> =
    !args.isLayoutCheck || mainElement === null || mainRect === undefined
      ? []
      : Array.from(mainElement.querySelectorAll('[data-mechane-bleed="full"]')).flatMap(
          (node): ReadonlyArray<VerifyViolation> => {
            if (node.closest('[data-mechane-page="record"]') !== null) {
              return [];
            }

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

  const outermostBlocks =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-block]')).filter((element) => {
          if (element.parentElement?.closest('[data-mechane-block]') !== null) {
            return false;
          }

          if (!args.isLayoutCheck) {
            return true;
          }

          const rect = element.getBoundingClientRect();

          return rect.width > 0 && rect.height > 0;
        });

  const blockViolations: ReadonlyArray<VerifyViolation> =
    outermostBlocks.length > args.maxBlocks
      ? [
          {
            code: 'too-many-blocks',
            message: `Active view renders ${outermostBlocks.length} top-level blocks (max ${args.maxBlocks}). Move additional views into WorkspacePage tabs or separate sidebar routes.`,
          },
        ]
      : [];

  const detachedControlViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-collection-controls]')).flatMap(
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

  const tableInsetViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-table]')).flatMap(
          (table): ReadonlyArray<VerifyViolation> => {
            if (table.closest('[data-mechane-page="record"]') !== null) {
              return [];
            }

            const nearestBleed = table.closest<HTMLElement>('[data-mechane-bleed]');

            if (nearestBleed?.dataset['mechaneBleed'] === 'inset') {
              return [
                {
                  code: 'table-in-inset-bleed',
                  message:
                    'DataTable is rendered inside an inset surface on a workspace page. Use bleed="full" or CollectionPage/CollectionSection.',
                  selector: '[data-mechane-table]',
                },
              ];
            }

            return [];
          },
        );

  const chartFullBleedViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-chart]')).flatMap(
          (chart): ReadonlyArray<VerifyViolation> => {
            const nearestBleed = chart.closest<HTMLElement>('[data-mechane-bleed]');

            if (nearestBleed?.dataset['mechaneBleed'] === 'full') {
              return [
                {
                  code: 'chart-in-full-bleed',
                  message:
                    'Chart figure is rendered directly inside a full-bleed surface. Use bleed="inset" on WorkspacePage.',
                  selector: '[data-mechane-chart]',
                },
              ];
            }

            return [];
          },
        );

  const segmentedViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[role="radiogroup"]')).flatMap(
          (group): ReadonlyArray<VerifyViolation> => {
            const radios = group.querySelectorAll('[role="radio"]');

            if (radios.length <= args.segmentedOptionsMax) {
              return [];
            }

            return [
              {
                code: 'segmented-control-overcrowded',
                message: `SegmentedControl renders ${radios.length} options (max ${args.segmentedOptionsMax}). Use Combobox or SelectControl.`,
                selector: '[role="radiogroup"]',
              },
            ];
          },
        );

  const cellViolations: ReadonlyArray<VerifyViolation> = args.isLayoutCheck
    ? Array.from(doc.querySelectorAll('[data-mechane-table] tbody tr')).flatMap((row) => {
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
      })
    : [];

  return [
    ...horizontalViolations,
    ...toolbarViolations,
    ...fullBleedViolations,
    ...blockViolations,
    ...detachedControlViolations,
    ...tableInsetViolations,
    ...chartFullBleedViolations,
    ...segmentedViolations,
    ...cellViolations,
  ];
}

/**
 * Synchronously checks structural Mechane Elements invariants inside a rendered `Document` or container element (e.g.
 * Vitest + JSDOM + Testing Library) without requiring a real browser layout engine.
 */
export function verifyMechaneDocument(root?: ParentNode, options?: VerifyOptions): VerifyReport {
  const violations = runDomChecks({
    maxBlocks: options?.maxBlocks ?? DEFAULT_MAX_BLOCKS,
    edgeTolerancePx: options?.edgeTolerancePx ?? DEFAULT_EDGE_TOLERANCE_PX,
    cellOverflowTolerancePx: CELL_OVERFLOW_TOLERANCE_PX,
    snippetLimit: PREVIEW_MAX_CHARS,
    refreshWordsMax: REFRESH_WORDS_MAX,
    segmentedOptionsMax: options?.maxSegmentedOptions ?? DEFAULT_SEGMENTED_OPTIONS_MAX,
    forbiddenRefreshWords: FORBIDDEN_REFRESH_WORDS,
    isLayoutCheck: false,
    root,
  });

  return { isPassed: violations.length === 0, violations };
}

/** Evaluates live Mechane Elements layout, alignment, density, and toolbar invariants in a rendered browser page. */
export async function verifyMechanePage(page: VerifyPageLike, options?: VerifyOptions): Promise<VerifyReport> {
  const violations = await page.evaluate(runDomChecks, {
    maxBlocks: options?.maxBlocks ?? DEFAULT_MAX_BLOCKS,
    edgeTolerancePx: options?.edgeTolerancePx ?? DEFAULT_EDGE_TOLERANCE_PX,
    cellOverflowTolerancePx: CELL_OVERFLOW_TOLERANCE_PX,
    snippetLimit: PREVIEW_MAX_CHARS,
    refreshWordsMax: REFRESH_WORDS_MAX,
    segmentedOptionsMax: options?.maxSegmentedOptions ?? DEFAULT_SEGMENTED_OPTIONS_MAX,
    forbiddenRefreshWords: FORBIDDEN_REFRESH_WORDS,
    isLayoutCheck: true,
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
