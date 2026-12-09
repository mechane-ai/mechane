import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { checkElementsPaths } from '../bin/mechane-elements-check.mjs';
import type { CheckOptions, CheckReport } from '../bin/mechane-elements-check.mjs';

const DIST_CHECK_BINARY = resolve(import.meta.dirname, '..', 'dist', 'mechane-elements-check.mjs');
const SOURCE_CHECK_URL = pathToFileURL(resolve(import.meta.dirname, '..', 'bin', 'mechane-elements-check.mjs')).href;
const EXIT_SUCCESS = 0;
const EXPECTED_TWO_FINDINGS = 2;
const EXPECTED_TWO_UNSAFE_REFERENCES = 2;
const PASSING_UNSAFE_IMPORTS_COUNT = 2;
const FAILING_UNSAFE_IMPORTS_COUNT = 1;

function checkPathsWithBudget(
  scanPaths: ReadonlyArray<string>,
  options: { readonly cwd: string; readonly unsafeImportsCount: number },
): CheckReport {
  const budgetEntries: ReadonlyArray<readonly [string, number]> = [['maxUnsafe', options.unsafeImportsCount]];
  const rawOptions: CheckOptions = { cwd: options.cwd, ...Object.fromEntries(budgetEntries) };

  return checkElementsPaths(scanPaths, rawOptions);
}

async function createFixtureProject(context: TestContext, files: Readonly<Record<string, string>>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'mechane-elements-check-test-'));

  context.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(directory, name), content, 'utf8');
  }

  return directory;
}

function runCheckCli(
  cwd: string,
  argumentsList: ReadonlyArray<string>,
): { readonly isSuccess: boolean; readonly output: string } {
  const commandArgs = existsSync(DIST_CHECK_BINARY)
    ? [DIST_CHECK_BINARY, ...argumentsList]
    : [
        '--input-type=module',
        '-e',
        `import { runCheckCli } from ${JSON.stringify(SOURCE_CHECK_URL)}; const result = runCheckCli(); process.stdout.write(result.output); process.exitCode = result.ok ? 0 : 1;`,
        '--',
        ...argumentsList,
      ];

  const result = spawnSync('node', commandArgs, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  return { isSuccess: result.status === EXIT_SUCCESS, output: `${result.stdout}${result.stderr}` };
}

await describe('mechane-elements-check AST checker', async () => {
  await test('catches static re-export bypass from @mechane-ai/elements/unsafe', async (context) => {
    const directory = await createFixtureProject(context, {
      'reexport.ts': "export { UnsafeSelect } from '@mechane-ai/elements/unsafe';\n",
    });

    const report = checkElementsPaths(['reexport.ts'], { cwd: directory });

    assert.equal(report.unsafeRefs.length, 1);
    assert.ok(
      report.errors.some((finding) => finding.rule === 'mechane/no-unsafe-import'),
      `Expected mechane/no-unsafe-import, got: ${JSON.stringify(report.errors)}`,
    );
  });

  await test('catches dynamic reason={x} and compound UnsafeDrawer.Root missing reason', async (context) => {
    const directory = await createFixtureProject(context, {
      'unsafe-reasons.tsx': [
        "import { UnsafeDrawer, UnsafePanel } from '@mechane-ai/elements/unsafe';",
        'export function View({ why }: { readonly why: string }) {',
        '  return (',
        '    <div>',
        '      <UnsafePanel reason={why}>Dynamic reason</UnsafePanel>',
        '      <UnsafeDrawer.Root>',
        '        <UnsafeDrawer.Popup>Missing reason on compound root</UnsafeDrawer.Popup>',
        '      </UnsafeDrawer.Root>',
        '      <UnsafeDrawer.Root reason="Explicit custom drawer navigation host">',
        '        <UnsafeDrawer.Popup>Valid static reason</UnsafeDrawer.Popup>',
        '      </UnsafeDrawer.Root>',
        '    </div>',
        '  );',
        '}',
      ].join('\n'),
    });

    const report = checkElementsPaths(['unsafe-reasons.tsx'], { cwd: directory, allowUnsafe: true });
    const reasonErrors = report.errors.filter((finding) => finding.rule === 'mechane/no-unsafe-without-reason');

    assert.equal(
      reasonErrors.length,
      EXPECTED_TWO_FINDINGS,
      `Expected 2 reason errors, got: ${JSON.stringify(reasonErrors)}`,
    );
    assert.ok(reasonErrors.some((finding) => finding.message.includes('UnsafePanel')));
    assert.ok(reasonErrors.some((finding) => finding.message.includes('UnsafeDrawer.Root')));
  });

  await test('enforces --max-unsafe=<N> budget pass and fail in API and CLI', async (context) => {
    const directory = await createFixtureProject(context, {
      'a.tsx': [
        "import { UnsafePanel } from '@mechane-ai/elements/unsafe';",
        'export const A = () => <UnsafePanel reason="Legacy layout frame pending migration">A</UnsafePanel>;',
      ].join('\n'),
      'b.tsx': "export { UnsafeSelect } from '@mechane-ai/elements/unsafe';\n",
    });

    const passReport = checkPathsWithBudget(['a.tsx', 'b.tsx'], {
      cwd: directory,
      unsafeImportsCount: PASSING_UNSAFE_IMPORTS_COUNT,
    });

    assert.equal(passReport.unsafeRefs.length, EXPECTED_TWO_UNSAFE_REFERENCES);
    assert.equal(passReport.errors.length, 0);

    const failReport = checkPathsWithBudget(['a.tsx', 'b.tsx'], {
      cwd: directory,
      unsafeImportsCount: FAILING_UNSAFE_IMPORTS_COUNT,
    });

    assert.equal(failReport.unsafeRefs.length, EXPECTED_TWO_UNSAFE_REFERENCES);
    assert.equal(
      failReport.errors.filter((finding) => finding.rule === 'mechane/no-unsafe-import').length,
      EXPECTED_TWO_FINDINGS,
    );

    const cliPass = runCheckCli(directory, ['--max-unsafe=2', 'a.tsx', 'b.tsx']);

    assert.equal(cliPass.isSuccess, true, cliPass.output);
    assert.match(cliPass.output, /unsafe imports: 2 \/ max 2/);

    const cliFail = runCheckCli(directory, ['--max-unsafe=1', 'a.tsx', 'b.tsx']);

    assert.equal(cliFail.isSuccess, false);
    assert.match(cliFail.output, /mechane\/no-unsafe-import/);
    assert.match(cliFail.output, /exceeds --max-unsafe=1/);
  });

  await test('catches no-prose-in-table-secondary on secondary: (r) => r.notes', async (context) => {
    const directory = await createFixtureProject(context, {
      'columns.tsx': [
        "import { tableColumns } from '@mechane-ai/elements/collections';",
        'type Row = { readonly id: string; readonly name: string; readonly notes: string };',
        'export const cols = [',
        "  tableColumns.primary<Row>({ id: 'name', label: 'Name', text: (r) => r.name, secondary: (r) => r.notes }),",
        "  tableColumns.primary<Row>({ id: 'clean', label: 'Clean', text: (r) => r.name, secondary: (r) => r.id }),",
        '];',
      ].join('\n'),
    });

    const report = checkElementsPaths(['columns.tsx'], { cwd: directory });
    const proseErrors = report.errors.filter((finding) => finding.rule === 'mechane/no-prose-in-table-secondary');

    assert.equal(proseErrors.length, 1, `Expected 1 prose secondary error, got: ${JSON.stringify(proseErrors)}`);
    assert.match(proseErrors[0]?.message ?? '', /\.notes/);
  });

  await test('catches no-ephemeral-page-fetch when combining useState and useEffect(fetch)', async (context) => {
    const directory = await createFixtureProject(context, {
      'page.tsx': [
        "import { useEffect, useState } from 'react';",
        'export function RunsPage() {',
        '  const [data, setData] = useState<string | null>(null);',
        '  useEffect(() => {',
        "    void fetch('/api/runs').then((r) => r.text()).then(setData);",
        '  }, []);',
        '  return <div>{data}</div>;',
        '}',
      ].join('\n'),
    });

    const report = checkElementsPaths(['page.tsx'], { cwd: directory });

    assert.ok(
      report.errors.some((finding) => finding.rule === 'mechane/no-ephemeral-page-fetch'),
      `Expected mechane/no-ephemeral-page-fetch, got: ${JSON.stringify(report.errors)}`,
    );
  });

  await test('catches no-raw-html-controls and no-adhoc-layout-classname', async (context) => {
    const directory = await createFixtureProject(context, {
      'controls.tsx': [
        "import { Stack } from '@mechane-ai/elements';",
        'export function BadControls() {',
        '  return (',
        '    <Stack>',
        '      <div className="max-w-4xl px-6">',
        '        <button type="button">Raw button</button>',
        '        <input type="file" hidden />',
        '      </div>',
        '    </Stack>',
        '  );',
        '}',
      ].join('\n'),
    });

    const report = checkElementsPaths(['controls.tsx'], { cwd: directory });
    const rawHtmlErrors = report.errors.filter((finding) => finding.rule === 'mechane/no-raw-html-controls');
    const classErrors = report.errors.filter((finding) => finding.rule === 'mechane/no-adhoc-layout-classname');

    assert.equal(
      rawHtmlErrors.length,
      1,
      `Expected 1 raw control error (hidden file input exempt), got: ${JSON.stringify(rawHtmlErrors)}`,
    );
    assert.match(rawHtmlErrors[0]?.message ?? '', /<button>/);
    assert.equal(classErrors.length, 1, `Expected 1 adhoc layout class error, got: ${JSON.stringify(classErrors)}`);
    assert.match(classErrors[0]?.message ?? '', /max-w-4xl px-6/);
  });

  await test('does NOT false-positive no-refresh-button on non-action { label: "Refresh token" } while catching real refresh actions', async (context) => {
    const directory = await createFixtureProject(context, {
      'tokens.tsx': [
        "import { Stack } from '@mechane-ai/elements';",
        "export const credentialRow = { label: 'Refresh token', value: 'tok_123' };",
        'export function CleanView() {',
        '  return <Stack>{credentialRow.label}</Stack>;',
        '}',
      ].join('\n'),
      'bad-refresh.tsx': [
        "import { WorkspacePage } from '@mechane-ai/elements/layout';",
        'export function BadView() {',
        '  return (',
        '    <WorkspacePage',
        '      title="Runs"',
        "      action={{ kind: 'action', label: 'Refresh', onAction: () => undefined }}",
        "      body={{ kind: 'single', surface: <div /> }}",
        '    />',
        '  );',
        '}',
      ].join('\n'),
    });

    const cleanReport = checkElementsPaths(['tokens.tsx'], { cwd: directory });

    assert.equal(
      cleanReport.errors.filter((finding) => finding.rule === 'mechane/no-refresh-button').length,
      0,
      `Unexpected refresh-button error on non-action object: ${JSON.stringify(cleanReport.errors)}`,
    );

    const badReport = checkElementsPaths(['bad-refresh.tsx'], { cwd: directory });

    assert.equal(
      badReport.errors.filter((finding) => finding.rule === 'mechane/no-refresh-button').length,
      1,
      `Expected refresh-button error on action spec, got: ${JSON.stringify(badReport.errors)}`,
    );
  });
});
