# Repository contracts

These rules apply throughout the factory. Contracts 001 to 009 are adopted from
[tenet-contracts](https://github.com/macromackie/tenet-contracts) v11.0.0 and recorded in [.tenet.lock](../.tenet.lock);
each one's `governs` narrow it to the files it governs, and its **Local adaptations** hold this repository's values.
The [product contracts](../workspaces/core/.contracts/index.md) add the code, CLI, data and test rules of `workspaces/core`.

## Tests

- [Test curation](001-test-curation/CONTRACT.md): one smoke; consequential retained checks and synthetic catalog documentation.
- [Assertion integrity](002-test-assertion-integrity/CONTRACT.md): preserve the meaning of runtime and browser checks.

## Checks

- [Reproducible checks](003-ci-reproducible-checks/CONTRACT.md): pinned tools, exact target reuse, and one immutable candidate acceptance.
- [Check trust](004-ci-check-trust/CONTRACT.md): read-only source checks, explicit candidate builds, pinned actions, and no cache.
- [Verification budget](010-verification-budget/CONTRACT.md): sub-5s inner loop, bug/boundary-only rule gate, AST+JSDOM default UI verification, and contract restraint.

## Contracts, context and documents

- [Contract maintenance](005-contract-maintenance/CONTRACT.md): scoped contracts whose declared values the tools enforce.
- [Context notes](006-context-note-curation/CONTRACT.md): dated, sourced notes; task progress stays in GitHub.
- [Agent instruction files](007-context-agent-instruction-files/CONTRACT.md): one accurate AGENTS.md within its word budget.
- [Prose style](008-docs-prose-style/CONTRACT.md): short sentences and paragraphs, within the declared limits.
- [README structure](009-docs-readme-structure/CONTRACT.md): what the project is and how to start, within its word budget.
