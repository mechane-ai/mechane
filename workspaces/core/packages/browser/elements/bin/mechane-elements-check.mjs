import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.mts']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.wrangler', 'storybook-static']);
const MAX_SECTIONS = 2;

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
 */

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
 * Scans one TypeScript/JSX file for Mechane Elements anti-patterns.
 *
 * @param {string} filePath Absolute path to the file to scan.
 * @param {string} cwd Working directory for relative diagnostic paths.
 * @returns {{ readonly errors: ReadonlyArray<CheckError>; readonly unsafeRefs: ReadonlyArray<UnsafeRef> }} Errors and
 *   unsafe imports found in the file.
 */
function checkFile(filePath, cwd) {
  const source = readFileSync(filePath, 'utf8');
  const rel = relative(cwd, filePath);

  const refreshButtons = [
    ...source.matchAll(
      /<(?:Button|IconButton|TextButton|ToolbarAction|UnsafeToolbarAction)\b[^>]*>\s*(?:<[^>]+>\s*)*(Refresh|Reload|Refetch)\b/gi,
    ),
  ].map((match) => ({
    file: rel,
    line: lineOf(source, match.index),
    rule: 'mechane/no-refresh-button',
    message: `Manual "${match[1]}" button is forbidden. Live data updates automatically; show Retry only inside an inline failure EmptyState/ReadView.`,
  }));

  const refreshLabels = [...source.matchAll(/label\s*:\s*['"`](Refresh|Reload|Refetch)['"`]/gi)].map((match) => ({
    file: rel,
    line: lineOf(source, match.index),
    rule: 'mechane/no-refresh-button',
    message: `Manual "${match[1]}" action label is forbidden. Live reads refresh quietly without a manual Refresh button.`,
  }));

  const sectionMatches = [...source.matchAll(/<(?:PageSection|UnsafePageSection)\b/g)];
  const sectionErrors =
    sectionMatches.length > MAX_SECTIONS
      ? [
          {
            file: rel,
            line: lineOf(source, sectionMatches[MAX_SECTIONS]?.index ?? 0),
            rule: 'mechane/max-blocks-per-view',
            message: `Found ${sectionMatches.length} stacked sections in one view (max ${MAX_SECTIONS}). Use WorkspacePage with body={{ kind: 'tabs', ... }} or separate sidebar routes.`,
          },
        ]
      : [];

  const detachedQueries = [
    ...source.matchAll(/<DataTable\b[\s\S]{0,600}?query=\{\{\s*mode:\s*['"](local|controlled)['"]/g),
  ].map((match) => ({
    file: rel,
    line: lineOf(source, match.index),
    rule: 'mechane/no-detached-table-query',
    message: `DataTable with mode="${match[1]}" renders a detached toolbar. Use CollectionPage or CollectionSection so search/filters fuse into the header.`,
  }));

  const panelBloat = [
    ...source.matchAll(
      /<(?:Panel|UnsafePanel)\b[^>]*>[\s\S]{0,400}?<(?:DataTable|CollectionSection|MetricGrid|FigureGrid|BarChart|CurveChart|RunsChart|RankedBars|PipelineDiagram|TreeDiagram)\b/g,
    ),
  ].map((match) => ({
    file: rel,
    line: lineOf(source, match.index),
    rule: 'mechane/no-panel-card-bloat',
    message:
      'Do not wrap tables, metrics, or charts inside Panel cards. Render them directly inside WorkspacePage, CollectionPage, or RecordPage.',
  }));

  const unsafeRefs = [...source.matchAll(/from\s+['"]@mechane-ai\/elements\/unsafe['"]/g)].map((match) => ({
    file: rel,
    line: lineOf(source, match.index),
  }));

  const missingReasons = [...source.matchAll(/<(Unsafe[A-Z][A-Za-z0-9]*)\b([^>]*)>/g)]
    .filter((match) => !/\breason\s*=/.test(match[2]))
    .map((match) => ({
      file: rel,
      line: lineOf(source, match.index),
      rule: 'mechane/no-unsafe-without-reason',
      message: `<${match[1]}> requires a non-empty reason="..." prop documenting why a standard Mechane archetype does not fit.`,
    }));

  const inlineStyles =
    filePath.endsWith('.tsx') || filePath.endsWith('.jsx')
      ? [...source.matchAll(/\bstyle=\{\{([^}]*)\}\}/g)]
          .filter((match) => {
            const body = match[1].trim();

            return !(body.length > 0 && body.split(',').every((part) => /^\s*['"]--/.test(part) || part.trim() === ''));
          })
          .map((match) => ({
            file: rel,
            line: lineOf(source, match.index),
            rule: 'mechane/no-inline-style',
            message:
              'Avoid inline style={{ ... }} layout overrides in Mechane views. Let page archetypes and blocks own spacing and sizing.',
          }))
      : [];

  return {
    errors: [
      ...refreshButtons,
      ...refreshLabels,
      ...sectionErrors,
      ...detachedQueries,
      ...panelBloat,
      ...missingReasons,
      ...inlineStyles,
    ],
    unsafeRefs,
  };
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
          'Import from @mechane-ai/elements/unsafe detected. Migrate to WorkspacePage/CollectionPage/RecordPage, or pass --allow-unsafe during migration.',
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
