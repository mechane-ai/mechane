import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseSync } from 'oxc-parser';

const EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.mts']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.wrangler', 'storybook-static']);
const SECTIONS_MAX = 2;
const SEGMENTED_ITEMS_MAX = 4;
const UNSAFE_REASON_CHARS_MIN = 10;
const REFRESH_WORDS_MAX = 2;

const FORBIDDEN_REFRESH_WORDS = new Set(['refresh', 'reload', 'refetch']);
const REFRESH_ICON_NAMES = new Set(['RefreshCw', 'RefreshCcw', 'RotateCw', 'RotateCcw']);
const ACTION_BUTTON_NAMES = new Set(['Button', 'IconButton', 'TextButton', 'ToolbarAction', 'UnsafeToolbarAction']);
const DATA_SURFACE_NAMES = new Set([
  'DataTable',
  'UnsafeDataTable',
  'CollectionSection',
  'MetricGrid',
  'ChartGrid',
  'FigureGrid',
  'UnsafeFigureGrid',
  'BarChart',
  'CurveChart',
  'LineChart',
  'TimeSeriesChart',
  'RunsChart',
  'RankedBars',
  'PipelineDiagram',
  'TreeDiagram',
]);
const PAGE_ARCHETYPE_NAMES = new Set([
  'WorkspacePage',
  'CollectionPage',
  'WorkbenchPage',
  'FocusPage',
  'RecordPage.View',
]);
const TRIVIAL_UNSAFE_REASONS = new Set(['todo', 'temp', 'legacy', 'custom', 'needed', 'wip', 'fixme', 'hack']);
const DUAL_CONTROLLED_PAIRS = [
  ['value', 'defaultValue'],
  ['open', 'defaultOpen'],
  ['checked', 'defaultChecked'],
  ['selectedId', 'defaultSelectedId'],
];

/**
 * @typedef {{ readonly file: string; readonly line: number; readonly rule: string; readonly message: string }} CheckError
 *
 * @typedef {{ readonly file: string; readonly line: number }} UnsafeRef
 *
 * @typedef {{
 *   readonly errors: ReadonlyArray<CheckError>;
 *   readonly unsafeRefs: ReadonlyArray<UnsafeRef>;
 *   readonly fileCount: number;
 * }} CheckReport
 *
 * @typedef {Record<string, unknown>} AstNode
 */

/**
 * Narrow an unknown value to a plain object record when possible.
 *
 * @param {unknown} value Candidate AST value.
 * @returns {AstNode | null} Object record or null.
 */
function toNode(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return Object.fromEntries(Object.entries(value));
}

/**
 * Narrow an unknown value to an array of AST node records.
 *
 * @param {unknown} value Candidate AST child list.
 * @returns {ReadonlyArray<AstNode>} Array of child AST records.
 */
function toNodeArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  /** @type {AstNode[]} */
  const items = [];

  for (const item of value) {
    const node = toNode(item);

    if (node !== null) {
      items.push(node);
    }
  }

  return items;
}

/**
 * Collects source files under a file or directory path.
 *
 * @param {string} targetPath File or directory path to traverse.
 * @returns {ReadonlyArray<string>} Absolute paths to source files under targetPath.
 */
function collectFiles(targetPath) {
  const full = resolve(targetPath);
  const stat = statSync(full);

  if (stat.isFile()) {
    const isSource = EXTENSIONS.has(extname(full)) && !full.endsWith('.d.ts') && !full.endsWith('.stories.tsx');

    return isSource ? [full] : [];
  }

  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    if (IGNORED_DIRS.has(entry.name)) {
      return [];
    }

    const child = join(full, entry.name);

    if (entry.isDirectory()) {
      return collectFiles(child);
    }

    const isSource =
      EXTENSIONS.has(extname(entry.name)) && !entry.name.endsWith('.d.ts') && !entry.name.endsWith('.stories.tsx');

    return isSource ? [child] : [];
  });
}

/**
 * Computes 1-based line number for a string index.
 *
 * @param {string} source File source text.
 * @param {number} offset Zero-based character offset into source.
 * @returns {number} One-based line number.
 */
function lineOf(source, offset) {
  return source.slice(0, offset).split('\n').length;
}

/**
 * Returns true if the given label string looks like a manual Refresh/Reload/Refetch action.
 *
 * @param {string} label Raw action label text.
 * @returns {boolean} Whether the label is a forbidden manual refresh label.
 */
function isForbiddenRefreshText(label) {
  const words = label
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const first = words[0] ?? '';

  return words.length <= REFRESH_WORDS_MAX && FORBIDDEN_REFRESH_WORDS.has(first);
}

/**
 * Extracts a JSX element's dotted tag name (e.g. `Button`, `RecordPage.View`).
 *
 * @param {unknown} rawNameNode JSXOpeningElement.name AST node.
 * @returns {string} Dotted JSX tag name or empty string.
 */
function jsxTagName(rawNameNode) {
  const nameNode = toNode(rawNameNode);

  if (nameNode === null) {
    return '';
  }

  if (nameNode.type === 'JSXIdentifier' && typeof nameNode.name === 'string') {
    return nameNode.name;
  }

  if (nameNode.type === 'JSXMemberExpression') {
    const objectName = jsxTagName(nameNode.object);
    const propName = jsxTagName(nameNode.property);

    return objectName.length > 0 && propName.length > 0 ? `${objectName}.${propName}` : '';
  }

  return '';
}

/**
 * Extracts a static string value from a literal, template literal without expressions, or JSXAttribute value.
 *
 * @param {unknown} rawNode Expression or JSXAttribute.value node.
 * @returns {string | null} Resolved static string or null when dynamic.
 */
function staticStringOf(rawNode) {
  const node = toNode(rawNode);

  if (node === null) {
    return null;
  }

  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }

  if (node.type === 'JSXExpressionContainer') {
    return staticStringOf(node.expression);
  }

  if (node.type === 'TemplateLiteral' && toNodeArray(node.expressions).length === 0) {
    const quasis = toNodeArray(node.quasis);
    const first = quasis.at(0);

    if (first === undefined) {
      return null;
    }

    const valueRecord = toNode(first.value);

    if (valueRecord !== null && typeof valueRecord.cooked === 'string') {
      return valueRecord.cooked;
    }
  }

  return null;
}

/**
 * Collects plain static text inside a JSXElement's children.
 *
 * @param {ReadonlyArray<AstNode>} children JSXElement.children array.
 * @returns {string} Concatenated static text.
 */
function jsxStaticText(children) {
  return children
    .map((child) => {
      if (child.type === 'JSXText' && typeof child.value === 'string') {
        return child.value;
      }

      if (child.type === 'JSXExpressionContainer') {
        return staticStringOf(child.expression) ?? '';
      }

      if (child.type === 'JSXElement') {
        return jsxStaticText(toNodeArray(child.children));
      }

      return '';
    })
    .join(' ')
    .trim();
}

/**
 * Checks whether a JSXElement subtree contains an icon matching one of the forbidden refresh icon names.
 *
 * @param {ReadonlyArray<AstNode>} children JSXElement.children array.
 * @returns {string | null} First matched icon tag name or null.
 */
function findRefreshIconInChildren(children) {
  for (const child of children) {
    if (child.type === 'JSXElement') {
      const opening = toNode(child.openingElement);
      const tag = jsxTagName(opening?.name);

      if (REFRESH_ICON_NAMES.has(tag)) {
        return tag;
      }

      const nested = findRefreshIconInChildren(toNodeArray(child.children));

      if (nested !== null) {
        return nested;
      }
    }
  }

  return null;
}

/**
 * Extracts a named JSXAttribute from a JSXOpeningElement.
 *
 * @param {AstNode} opening JSXOpeningElement node.
 * @param {string} attrName Attribute name to look up.
 * @returns {AstNode | undefined} Matching JSXAttribute node if present.
 */
function getJsxAttr(opening, attrName) {
  return toNodeArray(opening.attributes).find((attr) => {
    if (attr.type !== 'JSXAttribute') {
      return false;
    }

    const nameRecord = toNode(attr.name);

    return nameRecord !== null && nameRecord.name === attrName;
  });
}

/**
 * Checks whether an ObjectExpression consists solely of CSS custom property (`--*`) entries.
 *
 * @param {AstNode} objExpr ObjectExpression AST node.
 * @returns {boolean} True when all properties are CSS custom property keys.
 */
function isCssCustomPropsOnly(objExpr) {
  const props = toNodeArray(objExpr.properties);

  if (props.length === 0) {
    return false;
  }

  return props.every((prop) => {
    if (prop.type !== 'Property') {
      return false;
    }

    const key = toNode(prop.key);

    return key !== null && key.type === 'Literal' && typeof key.value === 'string' && key.value.startsWith('--');
  });
}

/**
 * Reads the static string value of a named property on an ObjectExpression.
 *
 * @param {unknown} rawExpr Expression AST node.
 * @param {string} propName Property name to inspect.
 * @returns {string | null} Static property string or null.
 */
function objectPropertyString(rawExpr, propName) {
  const expr = toNode(rawExpr);

  if (expr === null || expr.type !== 'ObjectExpression') {
    return null;
  }

  for (const prop of toNodeArray(expr.properties)) {
    if (prop.type === 'Property') {
      const key = toNode(prop.key);
      const keyName =
        key?.type === 'Identifier' && typeof key.name === 'string'
          ? key.name
          : key?.type === 'Literal' && typeof key.value === 'string'
            ? key.value
            : '';

      if (keyName === propName) {
        return staticStringOf(prop.value);
      }
    }
  }

  return null;
}

/**
 * Checks whether an AST subtree contains a `.map(...)` call expression.
 *
 * @param {unknown} value AST node to search.
 * @returns {boolean} True if any `.map(...)` CallExpression exists within value.
 */
function containsMapCall(value) {
  if (Array.isArray(value)) {
    return value.some((item) => containsMapCall(item));
  }

  const record = toNode(value);

  if (record === null) {
    return false;
  }

  if (record.type === 'CallExpression') {
    const callee = toNode(record.callee);
    const prop = toNode(callee?.property);

    if (callee?.type === 'MemberExpression' && prop?.name === 'map') {
      return true;
    }
  }

  return Object.entries(record).some(
    ([key, child]) => key !== 'loc' && key !== 'start' && key !== 'end' && containsMapCall(child),
  );
}

/**
 * Counts direct or nested JSXElement nodes matching a tag predicate within a JSX subtree.
 *
 * @param {unknown} value AST node to scan.
 * @param {(tag: string) => boolean} matches Tag predicate.
 * @returns {number} Count of matching JSX elements.
 */
function countMatchingJsx(value, matches) {
  if (Array.isArray(value)) {
    let total = 0;

    for (const item of value) {
      total += countMatchingJsx(item, matches);
    }

    return total;
  }

  const record = toNode(value);

  if (record === null) {
    return 0;
  }

  const opening = toNode(record.openingElement);
  let total = record.type === 'JSXElement' && matches(jsxTagName(opening?.name)) ? 1 : 0;

  for (const [key, child] of Object.entries(record)) {
    if (key !== 'loc' && key !== 'start' && key !== 'end') {
      total += countMatchingJsx(child, matches);
    }
  }

  return total;
}

/**
 * Scans one TypeScript/JSX file using `oxc-parser` AST traversal for Mechane Elements anti-patterns.
 *
 * @param {string} filePath Absolute path to the file to scan.
 * @param {string} cwd Working directory for relative diagnostic paths.
 * @returns {{ readonly errors: ReadonlyArray<CheckError>; readonly unsafeRefs: ReadonlyArray<UnsafeRef> }} Errors and
 *   unsafe imports found in the file.
 */
function checkFile(filePath, cwd) {
  const source = readFileSync(filePath, 'utf8');
  const rel = relative(cwd, filePath);
  const parsed = parseSync(filePath, source);

  /** @type {CheckError[]} */
  const errors = [];
  /** @type {UnsafeRef[]} */
  const unsafeRefs = [];
  /** @type {Map<string, { readonly source: string; readonly imported: string }>} */
  const importsByLocal = new Map();

  let hasElementsImport = false;
  let uiSdkImportStart = -1;

  for (const stmt of parsed.module.staticImports) {
    const specifier = stmt.moduleRequest.value;

    if (specifier.startsWith('@mechane-ai/elements')) {
      hasElementsImport = true;
    }

    if (specifier === '@mechane-ai/elements/unsafe') {
      unsafeRefs.push({ file: rel, line: lineOf(source, stmt.start) });
    }

    if (specifier.startsWith('@ui-sdk/react') && uiSdkImportStart === -1) {
      uiSdkImportStart = stmt.start;
    }

    for (const entry of stmt.entries) {
      if (entry.localName.value.length > 0 && entry.importName.name !== null) {
        importsByLocal.set(entry.localName.value, { source: specifier, imported: entry.importName.name });
      }
    }
  }

  if (hasElementsImport && uiSdkImportStart !== -1) {
    errors.push({
      file: rel,
      line: lineOf(source, uiSdkImportStart),
      rule: 'mechane/no-ui-sdk-alongside-elements',
      message:
        'Do not import @ui-sdk/react primitives alongside @mechane-ai/elements; compose Elements components instead.',
    });
  }

  /** @type {number[]} */
  const sectionOffsets = [];
  const isJsxFile = filePath.endsWith('.tsx') || filePath.endsWith('.jsx');

  /**
   * Resolves a JSX tag name back to its canonical imported symbol name when aliased.
   *
   * @param {string} rawTag JSX tag name as written.
   * @returns {{ readonly canonical: string; readonly fromUnsafe: boolean }} Canonical name and unsafe flag.
   */
  function resolveTag(rawTag) {
    const rootIdent = rawTag.split('.')[0] ?? rawTag;
    const binding = importsByLocal.get(rootIdent);

    if (binding === undefined) {
      return { canonical: rawTag, fromUnsafe: false };
    }

    const suffix = rawTag.includes('.') ? rawTag.slice(rootIdent.length) : '';

    return { canonical: `${binding.imported}${suffix}`, fromUnsafe: binding.source === '@mechane-ai/elements/unsafe' };
  }

  /**
   * Walks the AST while maintaining JSX ancestor context.
   *
   * @param {unknown} rawNode Current AST node.
   * @param {ReadonlyArray<string>} ancestors Canonical tag names of enclosing JSXElements.
   */
  function walk(rawNode, ancestors) {
    if (Array.isArray(rawNode)) {
      for (const item of rawNode) {
        walk(item, ancestors);
      }

      return;
    }

    const record = toNode(rawNode);

    if (record === null) {
      return;
    }

    const startOffset = typeof record.start === 'number' ? record.start : 0;

    if (record.type === 'Property') {
      const key = toNode(record.key);
      const keyName =
        key?.type === 'Identifier' && typeof key.name === 'string'
          ? key.name
          : key?.type === 'Literal' && typeof key.value === 'string'
            ? key.value
            : '';

      if (keyName === 'label') {
        const labelVal = staticStringOf(record.value);

        if (labelVal !== null && isForbiddenRefreshText(labelVal)) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-refresh-button',
            message: `Manual "${labelVal}" action label is forbidden. Live reads refresh quietly without a manual Refresh button.`,
          });
        }
      }
    }

    if (record.type === 'JSXElement') {
      const opening = toNode(record.openingElement);

      if (opening === null) {
        return;
      }

      const rawTag = jsxTagName(opening.name);
      const { canonical, fromUnsafe } = resolveTag(rawTag);
      const children = toNodeArray(record.children);
      const isInsideErrorBoundary = ancestors.includes('EmptyState') || ancestors.includes('ReadView');

      if (canonical === 'PageSection' || canonical === 'UnsafePageSection') {
        sectionOffsets.push(startOffset);
      }

      if (PAGE_ARCHETYPE_NAMES.has(canonical)) {
        const enclosingArchetype = ancestors.find((name) => PAGE_ARCHETYPE_NAMES.has(name));

        if (enclosingArchetype !== undefined) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-nested-page-archetypes',
            message: `Do not nest <${canonical}> inside <${enclosingArchetype}>. Use one page archetype per route.`,
          });
        }
      }

      if ((fromUnsafe || /^Unsafe[A-Z]/.test(canonical)) && !rawTag.includes('.')) {
        const reasonAttr = getJsxAttr(opening, 'reason');
        const reasonVal = reasonAttr === undefined ? null : staticStringOf(reasonAttr.value);
        const trimmed = reasonVal?.trim().toLowerCase() ?? '';
        const isTrivial =
          reasonVal !== null && (trimmed.length < UNSAFE_REASON_CHARS_MIN || TRIVIAL_UNSAFE_REASONS.has(trimmed));

        if (reasonAttr === undefined || isTrivial) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-unsafe-without-reason',
            message: `<${rawTag}> requires a concrete non-empty reason="..." prop (at least ${UNSAFE_REASON_CHARS_MIN} chars) explaining why a standard Mechane archetype does not fit.`,
          });
        }
      }

      if (ACTION_BUTTON_NAMES.has(canonical) && !isInsideErrorBoundary) {
        const text = jsxStaticText(children);
        const ariaAttr = getJsxAttr(opening, 'aria-label');
        const titleAttr = getJsxAttr(opening, 'title');
        const ariaText = ariaAttr === undefined ? null : staticStringOf(ariaAttr.value);
        const titleText = titleAttr === undefined ? null : staticStringOf(titleAttr.value);
        const refreshIcon = findRefreshIconInChildren(children);

        const forbiddenText =
          (text.length > 0 && isForbiddenRefreshText(text) ? text : null) ??
          (ariaText !== null && isForbiddenRefreshText(ariaText) ? ariaText : null) ??
          (titleText !== null && isForbiddenRefreshText(titleText) ? titleText : null);

        if (forbiddenText !== null || refreshIcon !== null) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-refresh-button',
            message: `Manual "${forbiddenText ?? refreshIcon}" button is forbidden. Live data updates automatically; show Retry only inside an inline failure EmptyState/ReadView.`,
          });
        }
      }

      if (canonical === 'DataTable') {
        const queryAttr = getJsxAttr(opening, 'query');
        const queryVal = toNode(queryAttr?.value);
        const queryExpr = queryVal?.type === 'JSXExpressionContainer' ? queryVal.expression : undefined;
        const mode = objectPropertyString(queryExpr, 'mode');

        if (mode === 'local' || mode === 'controlled') {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-detached-table-query',
            message: `DataTable with mode="${mode}" renders a detached toolbar. Use CollectionPage or CollectionSection so search/filters fuse into the header.`,
          });
        }
      }

      if (DATA_SURFACE_NAMES.has(canonical) && (ancestors.includes('Panel') || ancestors.includes('UnsafePanel'))) {
        errors.push({
          file: rel,
          line: lineOf(source, startOffset),
          rule: 'mechane/no-panel-card-bloat',
          message: `Do not wrap <${canonical}> inside a Panel card. Render data surfaces directly inside WorkspacePage, CollectionPage, or RecordPage.View.`,
        });
      }

      if (canonical === 'SegmentedControl.Root') {
        const hasDynamicMap = containsMapCall(children);
        const itemCount = countMatchingJsx(children, (tag) => resolveTag(tag).canonical === 'SegmentedControl.Item');

        if (hasDynamicMap || itemCount > SEGMENTED_ITEMS_MAX) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-segmented-control-overcrowded',
            message: `SegmentedControl must hold 2-${SEGMENTED_ITEMS_MAX} fixed options (no dynamic .map lists). Use Combobox or SelectControl for larger or dynamic choice sets.`,
          });
        }
      }

      if (isJsxFile) {
        const styleAttr = getJsxAttr(opening, 'style');

        if (styleAttr !== undefined) {
          const val = toNode(styleAttr.value);
          const expr = val?.type === 'JSXExpressionContainer' ? toNode(val.expression) : null;
          const isAllowed = expr !== null && expr.type === 'ObjectExpression' && isCssCustomPropsOnly(expr);

          if (!isAllowed) {
            const styleStart = typeof styleAttr.start === 'number' ? styleAttr.start : startOffset;

            errors.push({
              file: rel,
              line: lineOf(source, styleStart),
              rule: 'mechane/no-inline-style',
              message:
                'Avoid inline style={...} layout overrides in Mechane views. Let page archetypes and blocks own spacing and sizing.',
            });
          }
        }

        for (const [controlled, uncontrolled] of DUAL_CONTROLLED_PAIRS) {
          if (getJsxAttr(opening, controlled) !== undefined && getJsxAttr(opening, uncontrolled) !== undefined) {
            errors.push({
              file: rel,
              line: lineOf(source, startOffset),
              rule: 'mechane/no-dual-controlled-props',
              message: `<${rawTag}> passes both "${controlled}" and "${uncontrolled}". Choose either controlled or uncontrolled state.`,
            });
          }
        }
      }

      const nextAncestors = [...ancestors, canonical];

      walk(opening, ancestors);

      for (const child of children) {
        walk(child, nextAncestors);
      }

      return;
    }

    for (const [key, value] of Object.entries(record)) {
      if (key !== 'loc' && key !== 'start' && key !== 'end') {
        walk(value, ancestors);
      }
    }
  }

  walk(parsed.program, []);

  if (sectionOffsets.length > SECTIONS_MAX) {
    errors.push({
      file: rel,
      line: lineOf(source, sectionOffsets[SECTIONS_MAX] ?? 0),
      rule: 'mechane/max-blocks-per-view',
      message: `Found ${sectionOffsets.length} stacked sections in one view (max ${SECTIONS_MAX}). Use WorkspacePage with body={{ kind: 'tabs', ... }} or separate sidebar routes.`,
    });
  }

  return { errors, unsafeRefs };
}

/**
 * Checks the given source paths and returns a structured report.
 *
 * @param {ReadonlyArray<string>} scanPaths Files or directories to scan.
 * @param {{ readonly cwd?: string; readonly allowUnsafe?: boolean }} [options] Scanner options.
 * @returns {CheckReport} Aggregated findings and checked file count.
 */
export function checkElementsPaths(scanPaths, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const allowUnsafe = options.allowUnsafe === true;
  const targets = scanPaths.length > 0 ? scanPaths : ['src'];
  const files = targets.flatMap((target) => collectFiles(resolve(cwd, target)));
  const results = files.map((file) => checkFile(file, cwd));
  const unsafeRefs = results.flatMap((result) => result.unsafeRefs);
  const unsafeImportErrors = allowUnsafe
    ? []
    : unsafeRefs.map((ref) => ({
        file: ref.file,
        line: ref.line,
        rule: 'mechane/no-unsafe-import',
        message:
          'Import from @mechane-ai/elements/unsafe detected. Migrate to WorkspacePage/CollectionPage/RecordPage.View/WorkbenchPage, or pass --allow-unsafe during migration.',
      }));

  return {
    errors: [...results.flatMap((result) => result.errors), ...unsafeImportErrors],
    unsafeRefs,
    fileCount: files.length,
  };
}

/**
 * CLI entry point invoked by the generated `dist/mechane-elements-check.mjs` wrapper.
 *
 * @returns {{ readonly ok: boolean; readonly output: string }} Pass status and formatted CLI output.
 */
export function runCheckCli() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { 'allow-unsafe': { type: 'boolean', default: false } },
  });

  const report = checkElementsPaths(positionals, { allowUnsafe: values['allow-unsafe'] });

  if (report.errors.length > 0) {
    const lines = report.errors.map((err) => `${err.file}:${err.line}  error  ${err.rule}  ${err.message}`);
    const summary = `\nmechane-elements-check: ${report.errors.length} error(s) across ${report.fileCount} file(s).\n`;

    return { ok: false, output: `${lines.join('\n')}\n${summary}` };
  }

  const suffix = report.unsafeRefs.length > 0 ? `, ${report.unsafeRefs.length} /unsafe escape(s) allowed` : '';

  return { ok: true, output: `mechane-elements-check: passed (${report.fileCount} file(s) checked${suffix}).\n` };
}
