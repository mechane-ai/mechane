import { NodeType } from '@mechane/modules';
import { sha256Hex } from '@mechane/program';
import { Array, Option } from 'effect';
import { parseSync, Visitor } from 'oxc-parser';
import type { Expression, VariableDeclarator } from 'oxc-parser';

/** Source positions and spelling do not change a migration's behavior; literal values remain part of the hash. */
const SOURCE_METADATA: ReadonlySet<string> = new Set(['start', 'end', 'loc', 'range', 'raw']);

/** A store's migrations file, by its path, and its text. */
type Source = { readonly path: string; readonly text: string; readonly declaration: string };
type StoreHashesInput = Source & { readonly prefixes?: ReadonlyArray<Source> };

type ExpressionInput = { readonly expression: Expression };

/** Each declared step is hashed without source positions, retaining string and SQL contents exactly. */
type Prefix = { readonly declaration: string; readonly entries: ReadonlyArray<string> };
function migrationSteps({
  path,
  text,
  declaration,
  prefixes,
}: Source & { readonly prefixes?: ReadonlyArray<Prefix> }): ReadonlyArray<string> {
  const { program } = parseSync(path, text, { sourceType: 'module', lang: 'ts' });
  const steps: Array<string> = [];

  const keepSteps: (node: VariableDeclarator) => void = (node) => {
    const init = Option.fromNullishOr(node.init);

    if (node.id.type !== NodeType.Identifier || node.id.name !== declaration || Option.isNone(init)) {
      return;
    }

    const expression = migrationExpression({ expression: init.value });

    if (expression.type !== NodeType.ArrayExpression) {
      return;
    }

    const elements = Array.getSomes(expression.elements.map(Option.fromNullishOr));

    // Only a declared prefix at its original position can supply historical steps.
    for (const [index, element] of elements.entries()) {
      const prefix = prefixes?.[index];
      if (
        prefix &&
        element.type === NodeType.SpreadElement &&
        element.argument.type === NodeType.Identifier &&
        element.argument.name === prefix.declaration
      ) {
        steps.push(...prefix.entries);
      } else {
        steps.push(JSON.stringify(element, omitSourceMetadata));
      }
    }
  };

  new Visitor({ VariableDeclarator: keepSteps }).visit(program);

  return steps;
}

export function storeHashes(input: StoreHashesInput): ReadonlyArray<string> {
  const { prefixes = [], ...source } = input;
  const steps = migrationSteps({
    ...source,
    prefixes: prefixes.map((file) => ({ declaration: file.declaration, entries: migrationSteps(file) })),
  });
  const stepEntry: (step: string, index: number) => string = (step, index) =>
    `${index} ${sha256Hex({ contents: step })}`;

  return steps.map(stepEntry);
}

const omitSourceMetadata: (key: string, value: unknown) => unknown = (key, value) => {
  if (SOURCE_METADATA.has(key)) {
    return;
  }

  return value;
};

function migrationExpression({ expression }: ExpressionInput): Expression {
  if (expression.type === NodeType.AsExpression) {
    return expression.expression;
  }

  if (expression.type === NodeType.SatisfiesExpression) {
    return expression.expression;
  }

  return expression;
}
