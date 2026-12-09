import { Effect } from 'effect';
import { GenerateStep } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { readContracts } from './read-contracts.ts';

const CLAUSE_HEADING = /^##[ \t]+\S/u;
const FENCE_OPEN = /^ {0,3}(?<marker>`{3,}|~{3,})/u;

/** A native Tenet clause starts with an unindented second-level heading outside fenced code. */
function hasClause({ text }: { readonly text: string }): boolean {
  const lines = text.split('\n');
  const frontmatterEnd = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
  if (frontmatterEnd === -1) {
    return false;
  }

  let fence = '';

  for (const line of lines.slice(frontmatterEnd + 1)) {
    if (fence.length === 0) {
      if (CLAUSE_HEADING.test(line)) {
        return true;
      }

      fence = FENCE_OPEN.exec(line)?.groups?.['marker'] ?? '';
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.startsWith(fence) && trimmed === fence.charAt(0).repeat(trimmed.length)) {
      fence = '';
    }
  }

  return false;
}

/** The native map validates syntax but allows a document without any verdict-bearing clauses. */
export const checkContractClauses = Effect.fn('checkContractClauses')(function* (): Effect.fn.Return<
  void,
  GenerateFailed
> {
  const contracts = yield* readContracts();
  const empty = contracts.find((contract) => !hasClause(contract));

  if (empty !== undefined) {
    return yield* new GenerateFailed({
      step: GenerateStep.Read,
      path: empty.path,
      reason: 'Add a second-level Tenet clause heading outside fenced code',
    });
  }
});
