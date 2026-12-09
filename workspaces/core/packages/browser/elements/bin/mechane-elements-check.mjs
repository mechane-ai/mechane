import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseSync } from 'oxc-parser';

const EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.mts']);
const JSX_EXTENSIONS = new Set(['.tsx', '.jsx']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.wrangler', 'storybook-static']);
const SECTIONS_MAX = 2;
const SEGMENTED_ITEMS_MIN = 2;
const SEGMENTED_ITEMS_MAX = 4;
const UNSAFE_REASON_CHARS_MIN = 10;
const REFRESH_WORDS_MAX = 3;
const REFRESH_MODIFIER_WORDS_MIN = 2;
const DECIMAL_RADIX = 10;

const FORBIDDEN_REFRESH_WORDS = new Set(['refresh', 'reload', 'refetch']);
const REFRESH_MODIFIER_WORDS = new Set(['force', 'manual', 'hard', 'full']);
const REFRESH_ICON_NAMES = new Set(['RefreshCw', 'RefreshCcw', 'RotateCw', 'RotateCcw']);
const ACTION_BUTTON_NAMES = new Set([
  'Button',
  'IconButton',
  'TextButton',
  'ToolbarAction',
  'UnsafeToolbarAction',
  'ConfirmButton',
]);
const ACTION_OBJECT_KEYS = new Set(['onAction', 'onClick', 'onSelect', 'onConfirm', 'kind']);
const ACTION_PROP_NAMES = new Set(['action', 'actions', 'selectionActions', 'items']);
const ACTION_LABEL_KEYS = new Set(['label', 'aria-label', 'title']);
const UNSAFE_COMPOUND_ROOT_PARTS = new Set(['Root', 'Layout', 'Group']);
const STATIC_REASON_PROP_NAMES = new Set(['query', 'rowAction']);
const BLOCK_COMPONENT_NAMES = new Set([
  'PageSection',
  'UnsafePageSection',
  'CollectionSection',
  'ChartGrid',
  'MetricGrid',
  'SettingsSection',
  'DataTable',
  'Details',
]);
const DATA_SURFACE_NAMES = new Set([
  'DataTable',
  'UnsafeDataTable',
  'CollectionSection',
  'MetricGrid',
  'ChartGrid',
  'FigureGrid',
  'UnsafeFigureGrid',
  'Figure',
  'Details',
  'Timeline',
  'CardColumns',
  'LogViewer',
  'DiffViewer',
  'CodeBlock',
  'JsonViewer',
  'AreaChart',
  'BarChart',
  'CurveChart',
  'LineChart',
  'TimeSeriesChart',
  'SmallMultiples',
  'RunsChart',
  'RankedBars',
  'PipelineDiagram',
  'TreeDiagram',
  'Histogram',
  'BoxPlot',
  'ViolinPlot',
  'ECDF',
  'StripPlot',
  'Ridgeline',
  'ScatterPlot',
  'ScatterMatrix',
  'ContourPlot',
  'DensityMap',
  'EmbeddingMap',
  'ParallelCoordinates',
  'Matrix',
  'AttentionMatrix',
  'ConfusionMatrix',
  'CorrelationMatrix',
  'CalendarHeatmap',
  'AttributionGraph',
  'FlowDiagram',
  'RelationGraph',
  'Treemap',
  'Icicle',
  'EventStrip',
  'StreamTimeline',
  'TraceTimeline',
  'HorizonChart',
  'StepHistory',
  'Sparkline',
  'SlopeChart',
  'BumpChart',
  'BridgeChart',
  'Waterfall',
  'BulletBar',
  'DotPlot',
  'DumbbellPlot',
  'IntervalPlot',
  'BreakdownBar',
  'ImageAtlas',
  'ImageGrid',
  'TokenGrid',
  'TokenHeatmap',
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
  ['activeTab', 'defaultActiveTab'],
  ['pressed', 'defaultPressed'],
  ['expanded', 'defaultExpanded'],
];
const PROSE_FIELD_NAMES = new Set(['notes', 'description', 'summary', 'message', 'details', 'reason', 'error']);
const COLUMN_OBJECT_KEYS = new Set(['id', 'label', 'cell', 'value']);
const RAW_HTML_CONTROL_TAGS = new Set(['button', 'table', 'select', 'input', 'textarea', 'dialog']);
const TANSTACK_CACHE_PACKAGES = ['@tanstack/db', '@tanstack/query-core', '@tanstack/react-query'];
const FETCH_CALLEE_NAMES = new Set(['fetch', 'authFetch']);
const FUNCTION_NODE_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const SKIPPED_AST_KEYS = new Set(['loc', 'start', 'end']);
const ADHOC_LAYOUT_CLASS_RE = /^(?:[a-z0-9-]+:)*(?:max-w|px|py|p|mx|my|grid-cols|gap|space-y)-.+/;
const TEST_OR_STORY_RE = /(?:^|\/)(?:__tests__|stories)\/|\.(?:test|spec|stories)\.[cm]?[jt]sx?$/;

const USAGE = [
  'Usage: mechane-elements-check [options] [paths...]',
  '',
  'Scans TypeScript/JSX files for Mechane Elements grammar and architecture violations.',
  '',
  'Options:',
  '  --allow-unsafe        Allow unlimited @mechane-ai/elements/unsafe imports during migration',
  '  --max-unsafe=<N>      Allow up to N @mechane-ai/elements/unsafe imports/re-exports (default: 0)',
  '  -h, --help            Print this usage message',
].join('\n');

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
 *
 * @typedef {{
 *   readonly bodyOffsets: number[];
 *   readonly returnBranches: number[][];
 *   readonly activeBranch: number[] | null;
 * }} BlockScope
 *
 * @typedef {{
 *   readonly ancestors: ReadonlyArray<string>;
 *   readonly inActionProp: boolean;
 *   readonly blockScope: BlockScope;
 * }} WalkContext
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
  const results = [];

  for (const element of value) {
    const node = toNode(element);

    if (node !== null) {
      results.push(node);
    }
  }

  return results;
}

/**
 * Extracts a named function node from a `FunctionDeclaration` or function-initialized `VariableDeclarator`.
 *
 * @param {AstNode} record Candidate AST node.
 * @returns {{ readonly name: string; readonly fnNode: AstNode } | null} Extracted name and function node, or null.
 */
function extractNamedFunction(record) {
  if (record.type === 'FunctionDeclaration') {
    const id = toNode(record.id);
    const name = id?.type === 'Identifier' && typeof id.name === 'string' ? id.name : '';

    return { name, fnNode: record };
  }

  if (record.type === 'VariableDeclarator') {
    const id = toNode(record.id);
    const init = toNode(record.init);
    const name = id?.type === 'Identifier' && typeof id.name === 'string' ? id.name : '';

    if (init !== null && FUNCTION_NODE_TYPES.has(String(init.type))) {
      return { name, fnNode: init };
    }
  }

  return null;
}

/**
 * Creates an empty block-counting scope for a component or tab view.
 *
 * @returns {BlockScope} Fresh mutable block scope.
 */
function createBlockScope() {
  return { bodyOffsets: [], returnBranches: [], activeBranch: null };
}

/**
 * Returns true if the path belongs to `@mechane-ai/elements` internal package source.
 *
 * @param {string} filePath Absolute file path.
 * @returns {boolean} Whether the file is internal Elements implementation source.
 */
function isInternalElementsPath(filePath) {
  const normalized = filePath.replaceAll('\\', '/');

  return (
    normalized.includes('/packages/browser/elements/packages/') ||
    normalized.includes('/node_modules/@mechane-ai/elements/')
  );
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
  const normalized = label
    .trim()
    .toLowerCase()
    .replaceAll(/\bre-(fetch|load|fresh)\b/g, 're$1')
    .replaceAll('-', ' ');
  const words = normalized.split(/\s+/).filter((word) => word.length > 0);

  if (words.length === 0 || words.length > REFRESH_WORDS_MAX) {
    return false;
  }

  const first = words[0] ?? '';

  if (FORBIDDEN_REFRESH_WORDS.has(first)) {
    return true;
  }

  const second = words[1] ?? '';

  return (
    words.length >= REFRESH_MODIFIER_WORDS_MIN &&
    REFRESH_MODIFIER_WORDS.has(first) &&
    FORBIDDEN_REFRESH_WORDS.has(second)
  );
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
 * Returns true if the AST node is a concrete, non-trivial static string literal suitable for `reason="..."`.
 *
 * @param {unknown} rawNode Expression or JSXAttribute.value node.
 * @returns {boolean} Whether the reason value is a valid static literal.
 */
function isValidStaticReason(rawNode) {
  const value = staticStringOf(rawNode);

  if (value === null) {
    return false;
  }

  const trimmed = value.trim().toLowerCase();

  return trimmed.length >= UNSAFE_REASON_CHARS_MIN && !TRIVIAL_UNSAFE_REASONS.has(trimmed);
}

/**
 * Extracts the static key name of an ObjectExpression `Property` node.
 *
 * @param {AstNode} prop Property AST node.
 * @returns {string} Property name or empty string when computed/dynamic.
 */
function propertyKeyName(prop) {
  if (prop.computed === true) {
    return '';
  }

  const key = toNode(prop.key);

  if (key?.type === 'Identifier' && typeof key.name === 'string') {
    return key.name;
  }

  if (key?.type === 'Literal' && typeof key.value === 'string') {
    return key.value;
  }

  return '';
}

/**
 * Finds a named Property AST node on an ObjectExpression.
 *
 * @param {unknown} rawExpr Expression AST node.
 * @param {string} propName Property name to look up.
 * @returns {AstNode | null} Matching Property AST node or null.
 */
function objectPropertyNode(rawExpr, propName) {
  const expr = toNode(rawExpr);

  if (expr === null || expr.type !== 'ObjectExpression') {
    return null;
  }

  for (const prop of toNodeArray(expr.properties)) {
    if (prop.type === 'Property' && propertyKeyName(prop) === propName) {
      return prop;
    }
  }

  return null;
}

/**
 * Reads the static string value of a named property on an ObjectExpression.
 *
 * @param {unknown} rawExpr Expression AST node.
 * @param {string} propName Property name to inspect.
 * @returns {string | null} Static property string or null.
 */
function objectPropertyString(rawExpr, propName) {
  const prop = objectPropertyNode(rawExpr, propName);

  return prop === null ? null : staticStringOf(prop.value);
}

/**
 * Returns true when an ObjectExpression contains any property whose key is in `keySet`.
 *
 * @param {AstNode} objExpr ObjectExpression AST node.
 * @param {ReadonlySet<string>} keySet Candidate key names.
 * @returns {boolean} True when at least one matching key is present.
 */
function objectHasAnyKey(objExpr, keySet) {
  return toNodeArray(objExpr.properties).some((prop) => prop.type === 'Property' && keySet.has(propertyKeyName(prop)));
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
 * Checks whether an AST subtree contains a `.map(...)` call expression.
 *
 * @param {unknown} value AST node to search.
 * @returns {boolean} True if any `.map(...)` CallExpression exists within value.
 */
function containsMapCall(value) {
  if (Array.isArray(value)) {
    return value.some((entry) => containsMapCall(entry));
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

  return Object.entries(record).some(([key, child]) => !SKIPPED_AST_KEYS.has(key) && containsMapCall(child));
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

    for (const entry of value) {
      total += countMatchingJsx(entry, matches);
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
    if (!SKIPPED_AST_KEYS.has(key)) {
      total += countMatchingJsx(child, matches);
    }
  }

  return total;
}

/**
 * Searches an expression or callback AST subtree for direct property access to prose fields (`.notes`, `.description`,
 * `.summary`, `.message`, `.details`, `.reason`, `.error`).
 *
 * @param {unknown} value Expression or function AST node.
 * @returns {string | null} First matched prose field name or null.
 */
function findProseMemberAccess(value) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findProseMemberAccess(entry);

      if (found !== null) {
        return found;
      }
    }

    return null;
  }

  const record = toNode(value);

  if (record === null) {
    return null;
  }

  if (record.type === 'MemberExpression') {
    if (record.computed === true) {
      const propName = staticStringOf(record.property);

      if (propName !== null && PROSE_FIELD_NAMES.has(propName)) {
        return propName;
      }
    } else {
      const prop = toNode(record.property);

      if (prop?.type === 'Identifier' && typeof prop.name === 'string' && PROSE_FIELD_NAMES.has(prop.name)) {
        return prop.name;
      }
    }
  }

  for (const [key, child] of Object.entries(record)) {
    if (!SKIPPED_AST_KEYS.has(key)) {
      const found = findProseMemberAccess(child);

      if (found !== null) {
        return found;
      }
    }
  }

  return null;
}

/**
 * Returns true when an AST subtree contains a JSXElement or JSXFragment.
 *
 * @param {unknown} value AST node to inspect.
 * @returns {boolean} True when JSX exists in the subtree.
 */
function containsJsx(value) {
  if (Array.isArray(value)) {
    return value.some((entry) => containsJsx(entry));
  }

  const record = toNode(value);

  if (record === null) {
    return false;
  }

  if (record.type === 'JSXElement' || record.type === 'JSXFragment') {
    return true;
  }

  return Object.entries(record).some(([key, child]) => !SKIPPED_AST_KEYS.has(key) && containsJsx(child));
}

/**
 * Extracts a simple callee name for direct calls (`foo(...)`) or member calls (`obj.foo(...)`).
 *
 * @param {unknown} rawCallee CallExpression.callee AST node.
 * @returns {{ readonly name: string; readonly objectName: string }} Callee property/identifier name and optional object
 *   name.
 */
function readCalleeName(rawCallee) {
  const callee = toNode(rawCallee);

  if (callee === null) {
    return { name: '', objectName: '' };
  }

  if (callee.type === 'Identifier' && typeof callee.name === 'string') {
    return { name: callee.name, objectName: '' };
  }

  if (callee.type === 'MemberExpression' && callee.computed !== true) {
    const prop = toNode(callee.property);
    const obj = toNode(callee.object);
    const name = prop?.type === 'Identifier' && typeof prop.name === 'string' ? prop.name : '';
    const objectName = obj?.type === 'Identifier' && typeof obj.name === 'string' ? obj.name : '';

    return { name, objectName };
  }

  return { name: '', objectName: '' };
}

/**
 * Checks whether an AST subtree invokes `fetch`, `authFetch`, or any local fetch helper function.
 *
 * @param {unknown} value AST subtree to inspect.
 * @param {ReadonlySet<string>} localHelpers Names of local helper functions that invoke fetch.
 * @returns {boolean} True when a fetch call is found.
 */
function containsFetchCall(value, localHelpers) {
  if (Array.isArray(value)) {
    return value.some((entry) => containsFetchCall(entry, localHelpers));
  }

  const record = toNode(value);

  if (record === null) {
    return false;
  }

  if (record.type === 'CallExpression') {
    const { name } = readCalleeName(record.callee);

    if (FETCH_CALLEE_NAMES.has(name) || localHelpers.has(name)) {
      return true;
    }
  }

  return Object.entries(record).some(
    ([key, child]) => !SKIPPED_AST_KEYS.has(key) && containsFetchCall(child, localHelpers),
  );
}

/**
 * Returns true if an `Unsafe*` tag name requires a concrete `reason="..."` prop (standalone or compound root part).
 *
 * @param {string} canonical Resolved canonical JSX tag name.
 * @param {boolean} fromUnsafe Whether the symbol was imported from `@mechane-ai/elements/unsafe`.
 * @returns {boolean} True when `reason` is mandatory.
 */
function requiresUnsafeReasonTag(canonical, fromUnsafe) {
  if (!fromUnsafe && !/^Unsafe[A-Z]/.test(canonical)) {
    return false;
  }

  if (!canonical.includes('.')) {
    return true;
  }

  const lastPart = canonical.split('.').at(-1) ?? '';

  return UNSAFE_COMPOUND_ROOT_PARTS.has(lastPart);
}

/**
 * Checks whether a single React component or hook function combines `useState` with a `useEffect` fetch call.
 *
 * @param {AstNode} fnNode Function AST node.
 * @param {string} fnName Declared function/variable name (empty if anonymous).
 * @returns {number | null} Offset of the offending `useEffect` call, or null when clean.
 */
function findEphemeralEffectFetch(fnNode, fnName) {
  const isReactComponentOrHook = /^(?:[A-Z]|use[A-Z])/.test(fnName) || containsJsx(fnNode.body);

  if (!isReactComponentOrHook) {
    return null;
  }

  /** @type {Set<string>} */
  const localFetchHelpers = new Set();
  /** @type {{ readonly offset: number; readonly callback: AstNode | undefined }[]} */
  const effectCalls = [];
  const state = { hasUseState: false };

  /**
   * Scans the function body while skipping nested named component/hook functions.
   *
   * @param {unknown} rawNode Current AST node.
   */
  function scan(rawNode) {
    if (Array.isArray(rawNode)) {
      for (const entry of rawNode) {
        scan(entry);
      }

      return;
    }

    const record = toNode(rawNode);

    if (record === null) {
      return;
    }

    const namedFn = extractNamedFunction(record);

    if (namedFn !== null) {
      if (/^(?:[A-Z]|use[A-Z])/.test(namedFn.name)) {
        return;
      }

      if (namedFn.name.length > 0 && containsFetchCall(namedFn.fnNode.body, localFetchHelpers)) {
        localFetchHelpers.add(namedFn.name);
      }
    }

    if (record.type === 'CallExpression') {
      const { name } = readCalleeName(record.callee);

      if (name === 'useState') {
        state.hasUseState = true;
      }

      if (name === 'useEffect') {
        const args = toNodeArray(record.arguments);
        const startOffset = typeof record.start === 'number' ? record.start : 0;

        effectCalls.push({ offset: startOffset, callback: args.at(0) });
      }
    }

    for (const [key, child] of Object.entries(record)) {
      if (!SKIPPED_AST_KEYS.has(key)) {
        scan(child);
      }
    }
  }

  scan(fnNode.body);

  if (!state.hasUseState) {
    return null;
  }

  for (const effectCall of effectCalls) {
    if (containsFetchCall(effectCall.callback, localFetchHelpers)) {
      return effectCall.offset;
    }
  }

  return null;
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
  const normalizedPath = filePath.replaceAll('\\', '/');
  const isInternalFile = isInternalElementsPath(filePath);
  const isJsxFile = JSX_EXTENSIONS.has(extname(filePath));

  /** @type {CheckError[]} */
  const errors = [];
  /** @type {UnsafeRef[]} */
  const unsafeRefs = [];
  /** @type {Map<string, { readonly source: string; readonly imported: string }>} */
  const importsByLocal = new Map();
  /** @type {Set<number>} */
  const checkedSecondaryOffsets = new Set();
  /** @type {Set<number>} */
  const reportedBlockLines = new Set();

  for (const parseError of parsed.errors) {
    const firstLabel = parseError.labels.at(0);
    const offset = firstLabel === undefined ? 0 : firstLabel.start;

    errors.push({ file: rel, line: lineOf(source, offset), rule: 'mechane/parse-error', message: parseError.message });
  }

  let hasElementsImport = false;
  let hasTanstackCacheImport = false;

  for (const stmt of parsed.module.staticImports) {
    const specifier = stmt.moduleRequest.value;

    if (specifier.startsWith('@mechane-ai/elements')) {
      hasElementsImport = true;
    }

    if (specifier === '@mechane-ai/elements/unsafe') {
      unsafeRefs.push({ file: rel, line: lineOf(source, stmt.start) });
    }

    if (TANSTACK_CACHE_PACKAGES.some((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`))) {
      hasTanstackCacheImport = true;
    }

    if (!isInternalFile && specifier.startsWith('@ui-sdk/')) {
      errors.push({
        file: rel,
        line: lineOf(source, stmt.start),
        rule: 'mechane/no-ui-sdk-alongside-elements',
        message: `Do not import "${specifier}" primitives in consumer code; compose @mechane-ai/elements components instead.`,
      });
    }

    for (const entry of stmt.entries) {
      if (entry.localName.value.length > 0 && entry.importName.name !== null) {
        importsByLocal.set(entry.localName.value, { source: specifier, imported: entry.importName.name });
      }
    }
  }

  for (const stmt of parsed.module.staticExports) {
    const reexportsUnsafe = stmt.entries.some((entry) => entry.moduleRequest?.value === '@mechane-ai/elements/unsafe');

    if (reexportsUnsafe) {
      unsafeRefs.push({ file: rel, line: lineOf(source, stmt.start) });
    }

    const uiSdkEntry = stmt.entries.find((entry) => entry.moduleRequest?.value.startsWith('@ui-sdk/') === true);

    if (!isInternalFile && uiSdkEntry !== undefined) {
      errors.push({
        file: rel,
        line: lineOf(source, stmt.start),
        rule: 'mechane/no-ui-sdk-alongside-elements',
        message: `Do not re-export "${uiSdkEntry.moduleRequest?.value ?? '@ui-sdk/*'}" in consumer code; compose @mechane-ai/elements components instead.`,
      });
    }
  }

  /**
   * Resolves a JSX tag name or identifier back to its canonical imported symbol name when aliased.
   *
   * @param {string} rawTag JSX tag name or identifier as written.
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
   * Checks whether a JSXElement subtree contains an icon matching one of the forbidden refresh icon names.
   *
   * @param {ReadonlyArray<AstNode>} children JSXElement.children array.
   * @returns {string | null} First matched icon tag name or null.
   */
  function findRefreshIconInChildren(children) {
    for (const child of children) {
      if (child.type === 'JSXElement') {
        const opening = toNode(child.openingElement);
        const canonical = resolveTag(jsxTagName(opening?.name)).canonical;

        if (REFRESH_ICON_NAMES.has(canonical)) {
          return canonical;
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
   * Checks whether an expression (JSX element, identifier, or static string) references a forbidden refresh icon.
   *
   * @param {unknown} rawNode Expression or JSXAttribute.value node.
   * @returns {string | null} First matched refresh icon name or null.
   */
  function findRefreshIconInExpr(rawNode) {
    const node = toNode(rawNode);

    if (node === null) {
      return null;
    }

    if (node.type === 'JSXExpressionContainer') {
      return findRefreshIconInExpr(node.expression);
    }

    if (node.type === 'JSXElement') {
      const opening = toNode(node.openingElement);
      const canonical = resolveTag(jsxTagName(opening?.name)).canonical;

      if (REFRESH_ICON_NAMES.has(canonical)) {
        return canonical;
      }

      return findRefreshIconInChildren(toNodeArray(node.children));
    }

    if (node.type === 'Identifier' && typeof node.name === 'string') {
      const canonical = resolveTag(node.name).canonical;

      return REFRESH_ICON_NAMES.has(canonical) ? canonical : null;
    }

    const literal = staticStringOf(node);

    return literal !== null && REFRESH_ICON_NAMES.has(literal) ? literal : null;
  }

  /**
   * Validates a completed `BlockScope` and emits `mechane/max-blocks-per-view` if any view branch exceeds
   * `SECTIONS_MAX`.
   *
   * @param {BlockScope} scope Completed block scope.
   */
  function flushBlockScope(scope) {
    const branches =
      scope.returnBranches.length > 0
        ? scope.returnBranches.map((branch) => [...scope.bodyOffsets, ...branch])
        : [scope.bodyOffsets];

    for (const offsets of branches) {
      if (offsets.length > SECTIONS_MAX) {
        const line = lineOf(source, offsets[SECTIONS_MAX] ?? 0);

        if (!reportedBlockLines.has(line)) {
          reportedBlockLines.add(line);
          errors.push({
            file: rel,
            line,
            rule: 'mechane/max-blocks-per-view',
            message: `Found ${offsets.length} stacked blocks in one view (max ${SECTIONS_MAX}). Use WorkspacePage with body={{ kind: 'tabs', ... }} or separate sidebar routes.`,
          });
        }
      }
    }
  }

  /**
   * Checks a `secondary` prop/property AST value for direct prose field accesses.
   *
   * @param {unknown} rawValue Expression AST node for `secondary`.
   * @param {number} offset Source offset for diagnostics.
   */
  function checkSecondaryProse(rawValue, offset) {
    if (checkedSecondaryOffsets.has(offset)) {
      return;
    }

    checkedSecondaryOffsets.add(offset);
    const proseField = findProseMemberAccess(rawValue);

    if (proseField !== null) {
      errors.push({
        file: rel,
        line: lineOf(source, offset),
        rule: 'mechane/no-prose-in-table-secondary',
        message: `Table secondary text accesses prose field ".${proseField}". Keep secondary table values to short identifiers or metadata, and move prose to a detail view.`,
      });
    }
  }

  /**
   * Checks an `ObjectExpression` that represents an action/menu spec for forbidden refresh labels or icons.
   *
   * @param {AstNode} objExpr ObjectExpression node.
   * @param {number} startOffset Source offset for diagnostics.
   */
  function checkActionSpecObject(objExpr, startOffset) {
    for (const prop of toNodeArray(objExpr.properties)) {
      if (prop.type === 'Property') {
        const keyName = propertyKeyName(prop);
        const propStart = typeof prop.start === 'number' ? prop.start : startOffset;

        if (ACTION_LABEL_KEYS.has(keyName)) {
          const labelVal = staticStringOf(prop.value);

          if (labelVal !== null && isForbiddenRefreshText(labelVal)) {
            errors.push({
              file: rel,
              line: lineOf(source, propStart),
              rule: 'mechane/no-refresh-button',
              message: `Manual "${labelVal}" action label is forbidden. Live reads refresh quietly without a manual Refresh button.`,
            });
          }
        }

        if (keyName === 'icon') {
          const refreshIcon = findRefreshIconInExpr(prop.value);

          if (refreshIcon !== null) {
            errors.push({
              file: rel,
              line: lineOf(source, propStart),
              rule: 'mechane/no-refresh-button',
              message: `Manual "${refreshIcon}" action icon is forbidden. Live reads refresh quietly without a manual Refresh button.`,
            });
          }
        }
      }
    }
  }

  /**
   * Walks the AST while maintaining JSX ancestor, action-prop, and view block-counting context.
   *
   * @param {unknown} rawNode Current AST node.
   * @param {WalkContext} context Current traversal context.
   */
  function walk(rawNode, context) {
    if (Array.isArray(rawNode)) {
      for (const entry of rawNode) {
        walk(entry, context);
      }

      return;
    }

    const record = toNode(rawNode);

    if (record === null) {
      return;
    }

    const startOffset = typeof record.start === 'number' ? record.start : 0;

    if (record.type === 'ImportExpression') {
      const dynamicSpec = staticStringOf(record.source);

      if (dynamicSpec === '@mechane-ai/elements/unsafe') {
        unsafeRefs.push({ file: rel, line: lineOf(source, startOffset) });
      } else if (!isInternalFile && dynamicSpec !== null && dynamicSpec.startsWith('@ui-sdk/')) {
        errors.push({
          file: rel,
          line: lineOf(source, startOffset),
          rule: 'mechane/no-ui-sdk-alongside-elements',
          message: `Do not dynamically import "${dynamicSpec}" in consumer code; compose @mechane-ai/elements components instead.`,
        });
      }
    }

    const namedFn = context.ancestors.length === 0 ? extractNamedFunction(record) : null;

    if (namedFn !== null) {
      if (!isInternalFile && !hasTanstackCacheImport && !TEST_OR_STORY_RE.test(normalizedPath)) {
        const effectOffset = findEphemeralEffectFetch(namedFn.fnNode, namedFn.name);

        if (effectOffset !== null) {
          errors.push({
            file: rel,
            line: lineOf(source, effectOffset),
            rule: 'mechane/no-ephemeral-page-fetch',
            message:
              'Avoid ephemeral useEffect(fetch/authFetch) + useState page fetches. Use @tanstack/db, @tanstack/react-query, or @tanstack/query-core so routes stay cached across navigation.',
          });
        }
      }

      const fnScope = createBlockScope();

      walk(namedFn.fnNode.body, { ancestors: [], inActionProp: false, blockScope: fnScope });
      flushBlockScope(fnScope);

      return;
    }

    if (record.type === 'ReturnStatement' && context.ancestors.length === 0) {
      /** @type {number[]} */
      const branch = [];

      context.blockScope.returnBranches.push(branch);
      walk(record.argument, { ...context, blockScope: { ...context.blockScope, activeBranch: branch } });

      return;
    }

    if (record.type === 'Property') {
      const keyName = propertyKeyName(record);
      const valueNode = toNode(record.value);

      if (keyName === 'tabs' && valueNode?.type === 'ArrayExpression') {
        for (const tabElement of toNodeArray(valueNode.elements)) {
          const tabScope = createBlockScope();

          walk(tabElement, { ...context, blockScope: tabScope });
          flushBlockScope(tabScope);
        }

        return;
      }
    }

    if (record.type === 'ObjectExpression') {
      const isInsideErrorBoundary = context.ancestors.includes('EmptyState') || context.ancestors.includes('ReadView');

      if (!isInsideErrorBoundary && (context.inActionProp || objectHasAnyKey(record, ACTION_OBJECT_KEYS))) {
        checkActionSpecObject(record, startOffset);
      }

      if (objectHasAnyKey(record, COLUMN_OBJECT_KEYS)) {
        const secondaryProp = objectPropertyNode(record, 'secondary');

        if (secondaryProp !== null) {
          const secStart = typeof secondaryProp.start === 'number' ? secondaryProp.start : startOffset;

          checkSecondaryProse(secondaryProp.value, secStart);
        }
      }
    }

    if (record.type === 'CallExpression') {
      const { name, objectName } = readCalleeName(record.callee);
      const resolvedObject = objectName.length > 0 ? resolveTag(objectName).canonical : '';

      if (resolvedObject === 'tableColumns') {
        const args = toNodeArray(record.arguments);
        const firstArg = args.at(0);

        if (name === 'unsafeCell') {
          const reasonProp = objectPropertyNode(firstArg, 'reason');

          if (reasonProp === null || !isValidStaticReason(reasonProp.value)) {
            errors.push({
              file: rel,
              line: lineOf(source, startOffset),
              rule: 'mechane/no-unsafe-without-reason',
              message: `tableColumns.unsafeCell(...) requires a static string literal reason (at least ${UNSAFE_REASON_CHARS_MIN} chars) explaining why typed columns do not fit.`,
            });
          }
        }

        const secondaryProp = objectPropertyNode(firstArg, 'secondary');

        if (secondaryProp !== null) {
          const secStart = typeof secondaryProp.start === 'number' ? secondaryProp.start : startOffset;

          checkSecondaryProse(secondaryProp.value, secStart);
        }
      }
    }

    if (record.type === 'JSXAttribute') {
      const nameRecord = toNode(record.name);
      const attrName = typeof nameRecord?.name === 'string' ? nameRecord.name : '';
      const nextInActionProp = context.inActionProp || ACTION_PROP_NAMES.has(attrName);

      walk(record.value, { ...context, inActionProp: nextInActionProp });

      return;
    }

    if (record.type === 'JSXElement') {
      const opening = toNode(record.openingElement);

      if (opening === null) {
        return;
      }

      const rawTag = jsxTagName(opening.name);
      const { canonical, fromUnsafe } = resolveTag(rawTag);
      const children = toNodeArray(record.children);
      const isInsideErrorBoundary = context.ancestors.includes('EmptyState') || context.ancestors.includes('ReadView');

      if (
        BLOCK_COMPONENT_NAMES.has(canonical) &&
        !context.ancestors.some((ancestor) => BLOCK_COMPONENT_NAMES.has(ancestor))
      ) {
        const targetList = context.blockScope.activeBranch ?? context.blockScope.bodyOffsets;

        targetList.push(startOffset);
      }

      if (PAGE_ARCHETYPE_NAMES.has(canonical)) {
        const enclosingArchetype = context.ancestors.find((name) => PAGE_ARCHETYPE_NAMES.has(name));

        if (enclosingArchetype !== undefined) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-nested-page-archetypes',
            message: `Do not nest <${canonical}> inside <${enclosingArchetype}>. Use one page archetype per route.`,
          });
        }
      }

      if (requiresUnsafeReasonTag(canonical, fromUnsafe)) {
        const reasonAttr = getJsxAttr(opening, 'reason');

        if (reasonAttr === undefined || !isValidStaticReason(reasonAttr.value)) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-unsafe-without-reason',
            message: `<${rawTag}> requires a concrete static string literal reason="..." prop (at least ${UNSAFE_REASON_CHARS_MIN} chars) explaining why a standard Mechane archetype does not fit.`,
          });
        }
      }

      for (const propName of STATIC_REASON_PROP_NAMES) {
        const attr = getJsxAttr(opening, propName);
        const attrVal = toNode(attr?.value);
        const expr = attrVal?.type === 'JSXExpressionContainer' ? attrVal.expression : undefined;

        if (objectPropertyString(expr, 'mode') === 'static') {
          const reasonProp = objectPropertyNode(expr, 'reason');

          if (reasonProp === null || !isValidStaticReason(reasonProp.value)) {
            const attrStart = typeof attr?.start === 'number' ? attr.start : startOffset;

            errors.push({
              file: rel,
              line: lineOf(source, attrStart),
              rule: 'mechane/no-unsafe-without-reason',
              message: `<${rawTag} ${propName}={{ mode: 'static', ... }}> requires a concrete static string literal reason (at least ${UNSAFE_REASON_CHARS_MIN} chars).`,
            });
          }
        }
      }

      if (ACTION_BUTTON_NAMES.has(canonical) && !isInsideErrorBoundary) {
        const text = jsxStaticText(children);
        const ariaAttr = getJsxAttr(opening, 'aria-label');
        const titleAttr = getJsxAttr(opening, 'title');
        const iconAttr = getJsxAttr(opening, 'icon');
        const ariaText = ariaAttr === undefined ? null : staticStringOf(ariaAttr.value);
        const titleText = titleAttr === undefined ? null : staticStringOf(titleAttr.value);
        const refreshIcon = findRefreshIconInChildren(children) ?? findRefreshIconInExpr(iconAttr?.value);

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

        if (mode !== 'static') {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-detached-table-query',
            message:
              'DataTable requires a static query={{ mode: "static", reason: "..." }}. Use CollectionPage or CollectionSection so search/filters fuse into the header.',
          });
        }
      }

      if (canonical === 'DataTableText') {
        const secondaryAttr = getJsxAttr(opening, 'secondary');

        if (secondaryAttr !== undefined) {
          const secStart = typeof secondaryAttr.start === 'number' ? secondaryAttr.start : startOffset;

          checkSecondaryProse(secondaryAttr.value, secStart);
        }
      }

      if (
        DATA_SURFACE_NAMES.has(canonical) &&
        (context.ancestors.includes('Panel') || context.ancestors.includes('UnsafePanel'))
      ) {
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
        const outOfRange = itemCount > SEGMENTED_ITEMS_MAX || (itemCount > 0 && itemCount < SEGMENTED_ITEMS_MIN);

        if (hasDynamicMap || outOfRange) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-segmented-control-overcrowded',
            message: `SegmentedControl must hold ${SEGMENTED_ITEMS_MIN}-${SEGMENTED_ITEMS_MAX} fixed options (no dynamic .map lists). Use Combobox or SelectControl for larger or dynamic choice sets.`,
          });
        }
      }

      if (isJsxFile && hasElementsImport && RAW_HTML_CONTROL_TAGS.has(rawTag)) {
        const isHiddenFileInput =
          rawTag === 'input' &&
          staticStringOf(getJsxAttr(opening, 'type')?.value) === 'file' &&
          getJsxAttr(opening, 'hidden') !== undefined;

        if (!isHiddenFileInput) {
          errors.push({
            file: rel,
            line: lineOf(source, startOffset),
            rule: 'mechane/no-raw-html-controls',
            message: `Avoid raw HTML <${rawTag}> in Mechane views. Use the corresponding @mechane-ai/elements control instead.`,
          });
        }
      }

      if (isJsxFile) {
        const classAttr = getJsxAttr(opening, 'className');
        const classText = classAttr === undefined ? null : staticStringOf(classAttr.value);

        if (classText !== null) {
          const adhocClasses = classText
            .trim()
            .split(/\s+/)
            .filter((token) => ADHOC_LAYOUT_CLASS_RE.test(token));

          if (adhocClasses.length > 0) {
            const classStart = typeof classAttr?.start === 'number' ? classAttr.start : startOffset;

            errors.push({
              file: rel,
              line: lineOf(source, classStart),
              rule: 'mechane/no-adhoc-layout-classname',
              message: `Avoid ad-hoc layout utility class(es) "${adhocClasses.join(' ')}" in className. Let Mechane page archetypes and layout blocks own spacing and sizing.`,
            });
          }
        }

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

      const nextContext = { ...context, ancestors: [...context.ancestors, canonical] };

      walk(opening, context);

      for (const child of children) {
        walk(child, nextContext);
      }

      return;
    }

    for (const [key, value] of Object.entries(record)) {
      if (!SKIPPED_AST_KEYS.has(key)) {
        walk(value, context);
      }
    }
  }

  const rootScope = createBlockScope();

  walk(parsed.program, { ancestors: [], inActionProp: false, blockScope: rootScope });
  flushBlockScope(rootScope);

  return { errors, unsafeRefs };
}

/**
 * Checks the given source paths and returns a structured report.
 *
 * @param {ReadonlyArray<string>} scanPaths Files or directories to scan.
 * @param {{ readonly cwd?: string; readonly allowUnsafe?: boolean; readonly maxUnsafe?: number }} [options] Scanner
 *   options.
 * @returns {CheckReport} Aggregated findings and checked file count.
 */
export function checkElementsPaths(scanPaths, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const allowUnsafe = options.allowUnsafe === true;
  const maxUnsafe = typeof options.maxUnsafe === 'number' ? options.maxUnsafe : undefined;
  const targets = scanPaths.length > 0 ? scanPaths : ['src'];
  const files = targets.flatMap((target) => collectFiles(resolve(cwd, target)));
  const results = files.map((file) => checkFile(file, cwd));
  const unsafeRefs = results.flatMap((result) => result.unsafeRefs);
  const exceedsUnsafeBudget =
    !allowUnsafe && (maxUnsafe === undefined ? unsafeRefs.length > 0 : unsafeRefs.length > maxUnsafe);
  const unsafeImportErrors = exceedsUnsafeBudget
    ? unsafeRefs.map((ref) => ({
        file: ref.file,
        line: ref.line,
        rule: 'mechane/no-unsafe-import',
        message:
          maxUnsafe === undefined
            ? 'Import or re-export from @mechane-ai/elements/unsafe detected. Migrate to WorkspacePage/CollectionPage/RecordPage.View/WorkbenchPage, or pass --max-unsafe=<N> / --allow-unsafe during migration.'
            : `Unsafe import count (${unsafeRefs.length}) exceeds --max-unsafe=${maxUnsafe}. Migrate @mechane-ai/elements/unsafe usages to primary archetypes.`,
      }))
    : [];

  return {
    errors: [...results.flatMap((result) => result.errors), ...unsafeImportErrors],
    unsafeRefs,
    fileCount: files.length,
  };
}

/**
 * Parses the `--max-unsafe=<N>` CLI flag value into a non-negative integer or error message.
 *
 * @param {string | undefined} raw Raw CLI option value.
 * @returns {{ readonly value: number | undefined; readonly error: string | null }} Parsed integer or error text.
 */
function parseMaxUnsafeFlag(raw) {
  if (raw === undefined) {
    return { value: undefined, error: null };
  }

  if (!/^\d+$/.test(raw)) {
    return {
      value: undefined,
      error: `mechane-elements-check: --max-unsafe must be a non-negative integer (received "${raw}").\n`,
    };
  }

  return { value: Number.parseInt(raw, DECIMAL_RADIX), error: null };
}

/**
 * CLI entry point invoked by the generated `dist/mechane-elements-check.mjs` wrapper.
 *
 * @returns {{ readonly ok: boolean; readonly output: string }} Pass status and formatted CLI output.
 */
export function runCheckCli() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      'allow-unsafe': { type: 'boolean', default: false },
      'max-unsafe': { type: 'string' },
      'help': { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    return { ok: true, output: `${USAGE}\n` };
  }

  const parsedMax = parseMaxUnsafeFlag(values['max-unsafe']);

  if (parsedMax.error !== null) {
    return { ok: false, output: parsedMax.error };
  }

  const maxUnsafe = parsedMax.value;
  const report = checkElementsPaths(positionals, {
    allowUnsafe: values['allow-unsafe'],
    ...(maxUnsafe !== undefined && { maxUnsafe }),
  });
  const budgetNote = maxUnsafe === undefined ? '' : ` (unsafe imports: ${report.unsafeRefs.length} / max ${maxUnsafe})`;

  if (report.errors.length > 0) {
    const lines = report.errors.map((err) => `${err.file}:${err.line}  error  ${err.rule}  ${err.message}`);
    const summary = `\nmechane-elements-check: ${report.errors.length} error(s) across ${report.fileCount} file(s)${budgetNote}.\n`;

    return { ok: false, output: `${lines.join('\n')}\n${summary}` };
  }

  const suffix =
    maxUnsafe === undefined
      ? report.unsafeRefs.length > 0
        ? `, ${report.unsafeRefs.length} /unsafe escape(s) allowed`
        : ''
      : `, unsafe imports: ${report.unsafeRefs.length} / max ${maxUnsafe}`;

  return { ok: true, output: `mechane-elements-check: passed (${report.fileCount} file(s) checked${suffix}).\n` };
}
