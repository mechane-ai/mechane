import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Expression, ObjectProperty, Program } from 'oxc-parser';
import type { Catalog } from '../bin/catalog.d.mts';
import { checkElementsPaths } from '../bin/mechane-elements-check.mjs';
import manifest from '../package.json' with { type: 'json' };
import { parseSource, publicEntries } from './catalog-source.mts';

const root = join(import.meta.dirname, '..');

function unwrapOnce(node: Expression): Expression | undefined {
  if (node.type === 'TSSatisfiesExpression') {
    return node.expression;
  }
  if (node.type === 'TSAsExpression') {
    return node.expression;
  }
  if (node.type === 'ParenthesizedExpression') {
    return node.expression;
  }
  return undefined;
}

function unwrapExpression(node: Expression): Expression {
  let current = node;
  let next = unwrapOnce(current);
  while (next !== undefined) {
    current = next;
    next = unwrapOnce(current);
  }
  return current;
}

function propertyName(property: ObjectProperty): string | undefined {
  if (property.computed) {
    return undefined;
  }
  if (property.key.type === 'Identifier') {
    return property.key.name;
  }
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
    return property.key.value;
  }
  return undefined;
}

function sanitizeId(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
}

function storyExportToId(exportName: string): string {
  return sanitizeId(exportName.replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2'));
}

function findVariableInit(program: Program, bindingName: string): Expression | undefined {
  for (const statement of program.body) {
    if (statement.type === 'VariableDeclaration') {
      const match = statement.declarations.find(
        (declarator) => declarator.id.type === 'Identifier' && declarator.id.name === bindingName,
      );
      if (match?.init !== undefined && match.init !== null) {
        return unwrapExpression(match.init);
      }
    }
  }
  return undefined;
}

function findFirstStoryExport(program: Program): string | undefined {
  for (const statement of program.body) {
    if (statement.type === 'ExportNamedDeclaration' && statement.exportKind !== 'type') {
      if (statement.declaration?.type === 'VariableDeclaration') {
        const declarator = statement.declaration.declarations[0];
        if (declarator?.id.type === 'Identifier' && declarator.id.name !== '__namedExportsOrder') {
          return declarator.id.name;
        }
      } else if (
        statement.declaration?.type === 'FunctionDeclaration' &&
        statement.declaration.id?.name !== undefined &&
        statement.declaration.id.name !== '__namedExportsOrder'
      ) {
        return statement.declaration.id.name;
      }
    }
  }
  return undefined;
}

function defaultExportExpression(storyPath: string, program: Program): Expression {
  const defaultExport = program.body.find((node) => node.type === 'ExportDefaultDeclaration');
  assert.ok(defaultExport !== undefined, `Missing default Storybook meta export in ${storyPath}`);
  const declaration = defaultExport.declaration;
  if (declaration.type === 'FunctionDeclaration') {
    assert.fail(`Expected a Storybook meta object export in ${storyPath}`);
  }
  if (declaration.type === 'ClassDeclaration') {
    assert.fail(`Expected a Storybook meta object export in ${storyPath}`);
  }
  if (declaration.type === 'TSInterfaceDeclaration') {
    assert.fail(`Expected a Storybook meta object export in ${storyPath}`);
  }
  return unwrapExpression(declaration);
}

function resolveMetaTarget(storyPath: string, program: Program): Expression {
  const exported = defaultExportExpression(storyPath, program);
  if (exported.type !== 'Identifier') {
    return exported;
  }
  const initialized = findVariableInit(program, exported.name);
  assert.ok(initialized !== undefined, `Expected an object Storybook meta in ${storyPath}`);
  return initialized;
}

function readMetaTitle(properties: ReadonlyArray<ObjectProperty>): string | undefined {
  const property = properties.find((item) => propertyName(item) === 'title');
  if (property === undefined) {
    return undefined;
  }
  const value = unwrapExpression(property.value);
  if (value.type === 'Literal' && typeof value.value === 'string') {
    return value.value;
  }
  return undefined;
}

function readMetaComponent(properties: ReadonlyArray<ObjectProperty>): string | undefined {
  const property = properties.find((item) => propertyName(item) === 'component');
  if (property === undefined) {
    return undefined;
  }
  const value = unwrapExpression(property.value);
  if (value.type === 'Identifier') {
    return value.name;
  }
  return undefined;
}

function parseStoryMetadata(storyPath: string, program: Program) {
  const target = resolveMetaTarget(storyPath, program);
  assert.equal(target.type, 'ObjectExpression', `Expected an object Storybook meta in ${storyPath}`);

  const properties = target.properties.filter((property): property is ObjectProperty => property.type === 'Property');
  const metaTitle = readMetaTitle(properties);
  const metaComponent = readMetaComponent(properties);
  const firstStory = findFirstStoryExport(program);
  return { metaTitle, metaComponent, firstStory };
}

function recipe(file: string, entries: ReturnType<typeof publicEntries>) {
  const path = `recipes/${file}`;
  const { source, parsed } = parseSource(path);
  const slug = file.slice(0, -'.tsx'.length);
  const storyPath = `src/stories/recipes/${slug}.stories.tsx`;
  const story = parseStoryMetadata(storyPath, parseSource(storyPath).parsed.program);
  const component = parsed.program.body.find((node) => {
    if (node.type !== 'ExportNamedDeclaration' || node.declaration?.type !== 'FunctionDeclaration') {
      return false;
    }
    return node.declaration.id?.name === story.metaComponent;
  });
  assert.ok(component !== undefined, `Use the exported recipe component in the Storybook meta for ${path}`);
  const docs = parsed.comments.findLast((comment) => {
    const adjacent = source.slice(comment.end, component.start).trim() === '';
    return comment.end <= component.start && adjacent && comment.value.startsWith('*');
  });
  assert.ok(docs !== undefined, `Describe the task and constraints on the exported recipe in ${path}`);
  const description = docs.value
    .split('\n')
    .map((line) => line.trim().replace(/^\*\s?/, ''))
    .join(' ')
    .trim();
  const imports = parsed.module.staticImports
    .filter((statement) => statement.moduleRequest.value !== 'react')
    .map((statement) => {
      const specifier = statement.moduleRequest.value;
      assert.notEqual(
        specifier,
        '@mechane-ai/elements/unsafe',
        `Recipes must use primary archetypes, never @mechane-ai/elements/unsafe: ${path}`,
      );
      const members = entries[specifier];
      assert.ok(members !== undefined, `Use a public Elements import in ${path}: ${specifier}`);
      for (const entry of statement.entries) {
        const name = entry.importName.name;
        assert.ok(name !== null && Object.hasOwn(members, name), `Unknown import ${name} in ${path}`);
      }
      return source.slice(statement.start, statement.end);
    });
  assert.ok(story.firstStory !== undefined, `Missing Storybook example for ${path}`);
  assert.ok(story.metaTitle !== undefined, `Name the Storybook example for ${path}`);
  const title = story.metaTitle.split('/').at(-1);
  assert.ok(title !== undefined, `Name the Storybook example for ${path}`);
  return {
    slug,
    title,
    description,
    path,
    story: `${sanitizeId(story.metaTitle)}--${storyExportToId(story.firstStory)}`,
    imports,
  };
}

function main(): void {
  const entries = publicEntries();
  for (const members of Object.values(entries)) {
    for (const { declaration } of Object.values(members)) {
      assert.ok(existsSync(join(root, declaration)), `Missing public declaration ${declaration}`);
    }
  }
  const files = readdirSync(join(root, 'recipes'))
    .filter((file) => file.endsWith('.tsx'))
    .toSorted();
  const recipeCheck = checkElementsPaths(['recipes'], { cwd: root });
  assert.equal(
    recipeCheck.errors.length,
    0,
    `Recipes failed mechane-elements-check:\n${recipeCheck.errors.map((err) => `${err.file}:${err.line} ${err.rule}: ${err.message}`).join('\n')}`,
  );
  const recipes = files.map((file) => recipe(file, entries));
  const catalog = { package: manifest.name, version: manifest.version, recipes, entries } satisfies Catalog;
  writeFileSync(join(root, 'dist/catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);
  writeFileSync(
    join(root, 'dist/mechane-elements-catalog.mjs'),
    [
      '#!/usr/bin/env node',
      "import catalog from './catalog.json' with { type: 'json' };",
      "import { runCatalog } from '../bin/mechane-elements-catalog.mjs';",
      'runCatalog(catalog);',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  writeFileSync(
    join(root, 'dist/mechane-elements-check.mjs'),
    [
      '#!/usr/bin/env node',
      "import { runCheckCli } from '../bin/mechane-elements-check.mjs';",
      'const result = runCheckCli();',
      '(result.ok ? process.stdout : process.stderr).write(result.output);',
      'if (!result.ok) { process.exit(1); }',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
}

main();
