/**
 * Automated DOM geometry and editorial-restraint verifier for Mechane Elements apps. Ships both:
 *
 * - `verifyMechaneDocument(root?, options?)` for synchronous Vitest / JSDOM / Testing Library tests
 * - `verifyMechanePage(page, options?)` for Playwright browser geometry verification
 * - `verifyNavigationNoFlash(root?)` / `assertNoNavigationFlash(root?)` for cached route revisit checks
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
  | 'horizontal-overflow'
  | 'tab-bar-not-top-level'
  | 'flush-tab-to-full-bleed-gap'
  | 'cell-alignment-mismatch'
  | 'table-secondary-too-long'
  | 'nested-page-archetype'
  | 'panel-wrapping-data-surface'
  | 'too-many-toolbar-actions'
  | 'navigation-flash';

export type VerifyViolation = {
  readonly code: VerifyViolationCode;
  readonly message: string;
  readonly selector?: string | undefined;
};

export type VerifyReport = { readonly isPassed: boolean; readonly violations: ReadonlyArray<VerifyViolation> };

export type VerifyOptions = {
  /** Maximum outermost content blocks allowed in the active viewport/tab (default: 2). */
  readonly maxBlocks?: number | undefined;
  /** Maximum edge delta in CSS pixels for full-bleed and alignment checks (default: 2). */
  readonly edgeTolerancePx?: number | undefined;
  /** Maximum options allowed in one SegmentedControl (default: 4). */
  readonly maxSegmentedOptions?: number | undefined;
  /** Maximum character length allowed in `[data-mechane-table-secondary]` sub-labels (default: 48). */
  readonly maxSecondaryLength?: number | undefined;
  /** Maximum `[data-mechane-page-action]` buttons allowed in one toolbar header (default: 3). */
  readonly maxToolbarActions?: number | undefined;
};

export type VerifyMechanePageOptions = VerifyOptions;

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
  readonly refreshModifierWordsMin: number;
  readonly segmentedOptionsMin: number;
  readonly segmentedOptionsMax: number;
  readonly maxSecondaryLength: number;
  readonly defaultMaxSecondaryLength: number;
  readonly defaultSentenceSecondaryLength: number;
  readonly maxToolbarActions: number;
  readonly forbiddenRefreshWords: ReadonlyArray<string>;
  readonly refreshModifierWords: ReadonlyArray<string>;
  readonly forbiddenTableBleeds: ReadonlyArray<string>;
  readonly isLayoutCheck: boolean;
  readonly root?: ParentNode | undefined;
};

const DEFAULT_MAX_BLOCKS = 2;
const DEFAULT_EDGE_TOLERANCE_PX = 2;
const DEFAULT_SEGMENTED_OPTIONS_MIN = 2;
const DEFAULT_SEGMENTED_OPTIONS_MAX = 4;
const DEFAULT_MAX_SECONDARY_LENGTH = 48;
const DEFAULT_SENTENCE_SECONDARY_LENGTH = 36;
const DEFAULT_MAX_TOOLBAR_ACTIONS = 3;
const CELL_OVERFLOW_TOLERANCE_PX = 3;
const PREVIEW_MAX_CHARS = 48;
const REFRESH_WORDS_MAX = 3;
const REFRESH_MODIFIER_WORDS_MIN = 2;
const FORBIDDEN_REFRESH_WORDS: ReadonlyArray<string> = ['refresh', 'reload', 'refetch'];
const REFRESH_MODIFIER_WORDS: ReadonlyArray<string> = ['force', 'manual', 'hard', 'full'];
const FORBIDDEN_TABLE_BLEEDS: ReadonlyArray<string> = ['inset', 'reading'];

const NAVIGATION_FLASH_SELECTOR =
  '[aria-busy="true"], [data-mechane-placeholder], [data-mechane-skeleton], [data-skeleton]';

function buildBrowserCheckArgs(
  options: VerifyOptions | undefined,
  isLayoutCheck: boolean,
  root?: ParentNode,
): BrowserCheckArgs {
  return {
    maxBlocks: options?.maxBlocks ?? DEFAULT_MAX_BLOCKS,
    edgeTolerancePx: options?.edgeTolerancePx ?? DEFAULT_EDGE_TOLERANCE_PX,
    cellOverflowTolerancePx: CELL_OVERFLOW_TOLERANCE_PX,
    snippetLimit: PREVIEW_MAX_CHARS,
    refreshWordsMax: REFRESH_WORDS_MAX,
    refreshModifierWordsMin: REFRESH_MODIFIER_WORDS_MIN,
    segmentedOptionsMin: DEFAULT_SEGMENTED_OPTIONS_MIN,
    segmentedOptionsMax: options?.maxSegmentedOptions ?? DEFAULT_SEGMENTED_OPTIONS_MAX,
    maxSecondaryLength: options?.maxSecondaryLength ?? DEFAULT_MAX_SECONDARY_LENGTH,
    defaultMaxSecondaryLength: DEFAULT_MAX_SECONDARY_LENGTH,
    defaultSentenceSecondaryLength: DEFAULT_SENTENCE_SECONDARY_LENGTH,
    maxToolbarActions: options?.maxToolbarActions ?? DEFAULT_MAX_TOOLBAR_ACTIONS,
    forbiddenRefreshWords: FORBIDDEN_REFRESH_WORDS,
    refreshModifierWords: REFRESH_MODIFIER_WORDS,
    forbiddenTableBleeds: FORBIDDEN_TABLE_BLEEDS,
    isLayoutCheck,
    root,
  };
}

function runDomChecks(args: BrowserCheckArgs): ReadonlyArray<VerifyViolation> {
  const root: ParentNode = args.root ?? globalThis.document;
  const doc = globalThis.document;
  const win = globalThis.window;
  const forbiddenWords: ReadonlySet<string> = new Set(args.forbiddenRefreshWords);
  const modifierWords: ReadonlySet<string> = new Set(args.refreshModifierWords);
  const forbiddenTableBleeds: ReadonlySet<string> = new Set(args.forbiddenTableBleeds);

  function isVisible(element: Element): boolean {
    if (element.closest('[hidden], [aria-hidden="true"]') !== null) {
      return false;
    }

    if (!args.isLayoutCheck) {
      return true;
    }

    const computed = win.getComputedStyle(element);

    if (computed.display === 'none' || computed.visibility === 'hidden') {
      return false;
    }

    const rect = element.getBoundingClientRect();

    return rect.width > 0 && rect.height > 0;
  }

  function isForbiddenRefreshLabel(raw: string): boolean {
    const normalized = raw
      .trim()
      .toLowerCase()
      .replaceAll(/\bre-(fetch|load|fresh)\b/g, 're$1')
      .replaceAll('-', ' ');

    const words = normalized.split(/\s+/).filter((word) => word.length > 0);

    if (words.length === 0 || words.length > args.refreshWordsMax) {
      return false;
    }

    const first = words[0] ?? '';

    if (forbiddenWords.has(first)) {
      return true;
    }

    const second = words[1] ?? '';

    return words.length >= args.refreshModifierWordsMin && modifierWords.has(first) && forbiddenWords.has(second);
  }

  const horizontalViolations: ReadonlyArray<VerifyViolation> =
    args.isLayoutCheck && doc.documentElement.scrollWidth > win.innerWidth + 1
      ? [
          {
            code: 'horizontal-overflow',
            message: `Document scrollWidth (${doc.documentElement.scrollWidth}px) exceeds viewport width (${win.innerWidth}px).`,
          },
        ]
      : [];

  const visibleToolbars = Array.from(root.querySelectorAll('[data-mechane-toolbar]')).filter(isVisible);

  const toolbarRefreshViolations: ReadonlyArray<VerifyViolation> = visibleToolbars.flatMap((toolbar) =>
    Array.from(toolbar.querySelectorAll('button, a'))
      .filter(isVisible)
      .flatMap((control): ReadonlyArray<VerifyViolation> => {
        const candidates = [control.getAttribute('aria-label'), control.getAttribute('title'), control.textContent]
          .map((value) => (value ?? '').trim())
          .filter((value) => value.length > 0);

        const matched = candidates.find(isForbiddenRefreshLabel);

        if (matched === undefined) {
          return [];
        }

        return [
          {
            code: 'refresh-button-in-toolbar',
            message: `Toolbar contains forbidden Refresh control "${matched}". Live reads update automatically; expose Retry only in inline failure states.`,
            selector: '[data-mechane-toolbar]',
          },
        ];
      }),
  );

  const toolbarActionCountViolations: ReadonlyArray<VerifyViolation> = visibleToolbars.flatMap(
    (toolbar): ReadonlyArray<VerifyViolation> => {
      const actions = Array.from(toolbar.querySelectorAll('[data-mechane-page-action]')).filter(isVisible);

      if (actions.length <= args.maxToolbarActions) {
        return [];
      }

      return [
        {
          code: 'too-many-toolbar-actions',
          message: `Toolbar renders ${actions.length} page actions (max ${args.maxToolbarActions}). Collapse secondary actions into a menu action.`,
          selector: '[data-mechane-toolbar]',
        },
      ];
    },
  );

  const nestedPageViolations: ReadonlyArray<VerifyViolation> = Array.from(
    root.querySelectorAll<HTMLElement>('[data-mechane-page] [data-mechane-page]'),
  )
    .filter(isVisible)
    .map((nested): VerifyViolation => {
      const outer = nested.parentElement?.closest<HTMLElement>('[data-mechane-page]');
      const outerKind = outer?.dataset['mechanePage'] ?? 'unknown';
      const innerKind = nested.dataset['mechanePage'] ?? 'unknown';

      return {
        code: 'nested-page-archetype',
        message: `Nested page archetype "${innerKind}" rendered inside "${outerKind}". Render one page archetype per route.`,
        selector: '[data-mechane-page] [data-mechane-page]',
      };
    });

  const panelSurfaceSelector =
    '[data-mechane-panel] [data-mechane-table], [data-mechane-panel] [data-mechane-chart], [data-mechane-panel] [data-mechane-surface]';

  const panelSurfaceViolations: ReadonlyArray<VerifyViolation> = Array.from(root.querySelectorAll(panelSurfaceSelector))
    .filter((surface) => {
      if (!isVisible(surface)) {
        return false;
      }

      const panel = surface.closest('[data-mechane-panel]');

      const enclosingSurface = surface.parentElement?.closest(
        '[data-mechane-table], [data-mechane-chart], [data-mechane-surface]',
      );

      if (enclosingSurface === null || enclosingSurface === undefined) {
        return true;
      }

      return panel === null || !panel.contains(enclosingSurface);
    })
    .map((): VerifyViolation => ({
      code: 'panel-wrapping-data-surface',
      message:
        'Data surface (table, chart, or surface block) is wrapped inside a Panel card. Render data surfaces directly inside a page archetype.',
      selector: '[data-mechane-panel]',
    }));

  const tablistInBodyViolations: ReadonlyArray<VerifyViolation> = Array.from(
    root.querySelectorAll('[data-page-viewport] [role="tablist"]'),
  )
    .filter((tablist) => isVisible(tablist) && tablist.closest('[data-mechane-tab-bar="top"]') === null)
    .map((): VerifyViolation => ({
      code: 'tab-bar-not-top-level',
      message:
        'Tablist is rendered inside the scrolling page body instead of the top-level [data-mechane-tab-bar="top"] band. Use WorkspacePage or RecordPage.View tabs.',
      selector: '[data-page-viewport] [role="tablist"]',
    }));

  const visibleTopTabBars = Array.from(root.querySelectorAll('[data-mechane-tab-bar="top"]')).filter(isVisible);

  const tabBarSiblingViolations: ReadonlyArray<VerifyViolation> = visibleTopTabBars.flatMap(
    (tabBar): ReadonlyArray<VerifyViolation> => {
      let sibling = tabBar.previousElementSibling;

      while (sibling !== null) {
        const isToolbarSibling =
          sibling.matches('[data-mechane-toolbar]') || sibling.querySelector('[data-mechane-toolbar]') !== null;

        if (isVisible(sibling) && !isToolbarSibling) {
          return [
            {
              code: 'tab-bar-not-top-level',
              message:
                'Non-toolbar content appears above [data-mechane-tab-bar="top"]. Keep the top tab bar flush immediately below the page toolbar.',
              selector: '[data-mechane-tab-bar="top"]',
            },
          ];
        }

        sibling = sibling.previousElementSibling;
      }

      return [];
    },
  );

  const mainElement = root.querySelector('main') ?? root.querySelector('[data-page-viewport]');
  const scopeRoot: ParentNode | null = mainElement ?? (args.isLayoutCheck ? null : root);
  const mainRect = mainElement?.getBoundingClientRect();

  const flushTabGapViolations: ReadonlyArray<VerifyViolation> = (() => {
    if (!args.isLayoutCheck || scopeRoot === null || visibleTopTabBars.length === 0) {
      return [];
    }

    const tabBar = visibleTopTabBars[0];
    const firstFullBleed = Array.from(scopeRoot.querySelectorAll('[data-mechane-bleed="full"]')).find(isVisible);

    if (tabBar === undefined || firstFullBleed === undefined) {
      return [];
    }

    const tabBarRect = tabBar.getBoundingClientRect();
    const firstSurfaceRect = firstFullBleed.getBoundingClientRect();
    const gap = Math.abs(firstSurfaceRect.top - tabBarRect.bottom);

    if (gap <= args.edgeTolerancePx) {
      return [];
    }

    return [
      {
        code: 'flush-tab-to-full-bleed-gap',
        message: `Gap of ${Math.round(firstSurfaceRect.top - tabBarRect.bottom)}px between top tab bar and full-bleed surface (tolerance ${args.edgeTolerancePx}px). Full-bleed surfaces must sit flush below the tab bar.`,
        selector: '[data-mechane-bleed="full"]',
      },
    ];
  })();

  const fullBleedViolations: ReadonlyArray<VerifyViolation> =
    !args.isLayoutCheck || mainElement === null || mainRect === undefined
      ? []
      : Array.from(mainElement.querySelectorAll('[data-mechane-bleed="full"]'))
          .filter(isVisible)
          .flatMap((node): ReadonlyArray<VerifyViolation> => {
            const rect = node.getBoundingClientRect();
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
          });

  const outermostSurfaces =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-surface]')).filter(
          (element) => isVisible(element) && element.parentElement?.closest('[data-mechane-surface]') === null,
        );

  const fallbackBlocks =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-block]')).filter((element) => {
          if (!isVisible(element) || element.matches('[data-mechane-surface]')) {
            return false;
          }

          if (element.parentElement?.closest('[data-mechane-block], [data-mechane-surface]') !== null) {
            return false;
          }

          return !Array.from(element.querySelectorAll('[data-mechane-surface]')).some(isVisible);
        });

  const totalBlocks = outermostSurfaces.length + fallbackBlocks.length;

  const blockViolations: ReadonlyArray<VerifyViolation> =
    totalBlocks > args.maxBlocks
      ? [
          {
            code: 'too-many-blocks',
            message: `Active view renders ${totalBlocks} top-level blocks (max ${args.maxBlocks}). Move additional views into WorkspacePage tabs or separate sidebar routes.`,
          },
        ]
      : [];

  const detachedControlViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-collection-controls]'))
          .filter(isVisible)
          .flatMap((bar): ReadonlyArray<VerifyViolation> =>
            bar.closest('[data-mechane-collection-header], [data-mechane-tab-bar="top"]') === null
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
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-table]'))
          .filter(isVisible)
          .flatMap((table): ReadonlyArray<VerifyViolation> => {
            const insetAncestor = table.closest<HTMLElement>(
              '[data-mechane-bleed="inset"], [data-mechane-bleed="reading"]',
            );

            const bleed = insetAncestor?.dataset['mechaneBleed'] ?? '';

            if (forbiddenTableBleeds.has(bleed)) {
              return [
                {
                  code: 'table-in-inset-bleed',
                  message: `DataTable is rendered inside a "${bleed}" bleed surface. Tables require bleed="full" on every page archetype (including RecordPage).`,
                  selector: '[data-mechane-table]',
                },
              ];
            }

            return [];
          });

  const chartFullBleedViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-chart]'))
          .filter(isVisible)
          .flatMap((chart): ReadonlyArray<VerifyViolation> => {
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
          });

  const segmentedViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-segmented-control]'))
          .filter(isVisible)
          .flatMap((group): ReadonlyArray<VerifyViolation> => {
            const radios = group.querySelectorAll('[role="radio"]');

            if (radios.length >= args.segmentedOptionsMin && radios.length <= args.segmentedOptionsMax) {
              return [];
            }

            const message =
              radios.length < args.segmentedOptionsMin
                ? `SegmentedControl renders ${radios.length} option(s) (min ${args.segmentedOptionsMin}). Use a toggle or single action instead.`
                : `SegmentedControl renders ${radios.length} options (max ${args.segmentedOptionsMax}). Use Combobox or SelectControl.`;

            return [{ code: 'segmented-control-overcrowded', message, selector: '[data-mechane-segmented-control]' }];
          });

  const sentenceLimit = Number.isFinite(args.maxSecondaryLength)
    ? args.maxSecondaryLength >= args.defaultMaxSecondaryLength
      ? Math.round((args.maxSecondaryLength * args.defaultSentenceSecondaryLength) / args.defaultMaxSecondaryLength)
      : args.maxSecondaryLength
    : Number.POSITIVE_INFINITY;

  const tableSecondaryViolations: ReadonlyArray<VerifyViolation> =
    scopeRoot === null
      ? []
      : Array.from(scopeRoot.querySelectorAll('[data-mechane-table-secondary]'))
          .filter(isVisible)
          .flatMap((node): ReadonlyArray<VerifyViolation> => {
            const text = node.textContent.trim();
            const isTooLong = text.length > args.maxSecondaryLength;
            const hasSentenceProse = text.length > sentenceLimit && /[.,]\s+\S+\s+\S+/.test(text);

            if (!isTooLong && !hasSentenceProse) {
              return [];
            }

            const snippet = text.slice(0, args.snippetLimit);

            return [
              {
                code: 'table-secondary-too-long',
                message: `Table secondary text is too long or prose-like (${text.length} chars, max ${args.maxSecondaryLength}): "${snippet}". Keep secondary values to short identifiers or metadata.`,
                selector: '[data-mechane-table-secondary]',
              },
            ];
          });

  const cellAlignmentViolations: ReadonlyArray<VerifyViolation> =
    !args.isLayoutCheck || scopeRoot === null
      ? []
      : Array.from(
          scopeRoot.querySelectorAll<HTMLElement>(
            'td[data-mechane-table-align="end"], td[data-mechane-table-align="start"]',
          ),
        )
          .filter(isVisible)
          .flatMap((cell): ReadonlyArray<VerifyViolation> => {
            const primary = cell.querySelector('[data-mechane-table-primary]');
            const secondary = cell.querySelector('[data-mechane-table-secondary]');

            if (primary === null || secondary === null) {
              return [];
            }

            if (!isVisible(primary) || !isVisible(secondary)) {
              return [];
            }

            const align = cell.dataset['mechaneTableAlign'] ?? '';
            const primaryRect = primary.getBoundingClientRect();
            const secondaryRect = secondary.getBoundingClientRect();

            const delta =
              align === 'end'
                ? Math.abs(primaryRect.right - secondaryRect.right)
                : Math.abs(primaryRect.left - secondaryRect.left);

            if (delta <= args.edgeTolerancePx) {
              return [];
            }

            const edge = align === 'end' ? 'right' : 'left';

            return [
              {
                code: 'cell-alignment-mismatch',
                message: `Table cell primary and secondary ${edge} edges diverge by ${Math.round(delta)}px for align="${align}" (tolerance ${args.edgeTolerancePx}px).`,
                selector: `td[data-mechane-table-align="${align}"]`,
              },
            ];
          });

  const cellViolations: ReadonlyArray<VerifyViolation> = args.isLayoutCheck
    ? Array.from(doc.querySelectorAll('[data-mechane-table] tbody tr'))
        .filter(isVisible)
        .flatMap((row) =>
          Array.from(row.querySelectorAll('td')).flatMap((cell): ReadonlyArray<VerifyViolation> => {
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
          }),
        )
    : [];

  return [
    ...horizontalViolations,
    ...toolbarRefreshViolations,
    ...toolbarActionCountViolations,
    ...nestedPageViolations,
    ...panelSurfaceViolations,
    ...tablistInBodyViolations,
    ...tabBarSiblingViolations,
    ...flushTabGapViolations,
    ...fullBleedViolations,
    ...blockViolations,
    ...detachedControlViolations,
    ...tableInsetViolations,
    ...chartFullBleedViolations,
    ...segmentedViolations,
    ...tableSecondaryViolations,
    ...cellAlignmentViolations,
    ...cellViolations,
  ];
}

/**
 * Synchronously checks structural Mechane Elements invariants inside a rendered `Document` or container element (e.g.
 * Vitest + JSDOM + Testing Library) without requiring a real browser layout engine.
 */
export function verifyMechaneDocument(root?: ParentNode, options?: VerifyOptions): VerifyReport {
  const violations = runDomChecks(buildBrowserCheckArgs(options, false, root));

  return { isPassed: violations.length === 0, violations };
}

/** Evaluates live Mechane Elements layout, alignment, density, and toolbar invariants in a rendered browser page. */
export async function verifyMechanePage(page: VerifyPageLike, options?: VerifyOptions): Promise<VerifyReport> {
  const violations = await page.evaluate(runDomChecks, buildBrowserCheckArgs(options, true));

  return { isPassed: violations.length === 0, violations };
}

/**
 * Inspects a rendered container after navigating back to a previously loaded route to verify zero loading flash
 * (`[aria-busy="true"]`, `[data-mechane-placeholder]`, or skeleton placeholders).
 */
export function verifyNavigationNoFlash(root?: ParentNode): VerifyReport {
  const container: ParentNode = root ?? globalThis.document;

  const flashNodes = Array.from(container.querySelectorAll<HTMLElement>(NAVIGATION_FLASH_SELECTOR)).filter(
    (node) => node.closest('[hidden], [aria-hidden="true"]') === null,
  );

  const violations: ReadonlyArray<VerifyViolation> = flashNodes.map((node) => {
    const indicator =
      node.getAttribute('aria-busy') === 'true'
        ? '[aria-busy="true"]'
        : Object.hasOwn(node.dataset, 'mechanePlaceholder')
          ? '[data-mechane-placeholder]'
          : 'skeleton';

    return {
      code: 'navigation-flash',
      message: `Navigation revisit flashed loading indicator ${indicator}. Keep cached route data warm in TanStack DB / Query so revisits render immediately.`,
      selector: NAVIGATION_FLASH_SELECTOR,
    };
  });

  return { isPassed: violations.length === 0, violations };
}

/** Formats a verification report into a readable multi-line summary (empty when passed). */
export function formatVerifyReport(report: VerifyReport): string {
  if (report.isPassed) {
    return '';
  }

  const summary = report.violations.map((violation) => `- [${violation.code}] ${violation.message}`).join('\n');

  return `Mechane page verification failed with ${report.violations.length} violation(s):\n${summary}`;
}
