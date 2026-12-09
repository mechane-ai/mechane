import { contractLayout } from '@mechane/rule-shapes';
import { Effect, Option } from 'effect';
import { GenerateStep } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { readContracts } from './read-contracts.ts';

/** The native map validates syntax but allows a document without any verdict-bearing clauses. */
export const checkContractClauses = Effect.fn('checkContractClauses')(function* (): Effect.fn.Return<
  void,
  GenerateFailed
> {
  const contracts = yield* readContracts();
  const empty = contracts.find((contract) => Option.isNone(contractLayout(contract).clauseStart));

  if (empty !== undefined) {
    return yield* new GenerateFailed({
      step: GenerateStep.Read,
      path: empty.path,
      reason: 'Add a second-level Tenet clause heading outside fenced code',
    });
  }
});
