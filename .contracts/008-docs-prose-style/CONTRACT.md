---
id: docs-prose-style
kind: package
owner: mechane-factory
governs:
  - "README.md"
  - "AGENTS.md"
  - ".config/README.md"
  - ".config/runbook.md"
---

# Docs prose style

Write documentation in short, direct sentences that lead with what the reader does or needs.

### Rules

Apply these rules to the prose of READMEs, guides, and reference pages in the governed scope, and not to code comments.
Declare a maximum sentence length in words and a maximum paragraph length in sentences, and keep prose within both.
Lead each section and paragraph with the action, answer, or fact the reader needs, and follow it with the reason.
Write each step a reader performs in the active voice and the imperative mood, such as "Run the check" instead of "The check can be run".
Replace grading words, such as fast, easy, robust, simple, or significantly, with the measurement they stand for, or delete them.
Never use filler phrases such as "it is important to note that", "in order to", or "please note".
Expand each acronym and internal name on first use, or link to its definition, unless it is a standard term of the reader's field, such as HTTP or JSON.
Use a numbered list for three or more steps that need prose, one code block for a run of commands, a bulleted list for three or more parallel items, and a table for items compared on several attributes.
Format every command, path, identifier, or code fragment a reader may copy as code, and put a multi-line one in a code block.
Give each paragraph one idea.

Violation: "It is important to note that the import is significantly faster now, so in order to use it you should run the sync first."
Allowed: "Run the sync before the import; the import takes 4 minutes for 10,000 invoices."

### Checks

Count the words in each changed sentence and the sentences in each changed paragraph, and compare them with the declared maximums.
Does each changed paragraph's first sentence state what the reader does or needs?
Search changed prose for grading words and filler phrases.

### Local adaptations

A sentence holds at most `sentenceWords` words, and a paragraph at most `paragraphSentences` sentences; list items count as sentences, not paragraphs.
The documents check of `mise -C workspaces/core run checks` counts both in each document that a contract's `documentWords` budgets and in each of `unbudgetedDocuments`, the runbook, which holds the steps both READMEs' budgets leave out.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `sentenceWords` 30; `paragraphSentences` 5; `unbudgetedDocuments` `.config/runbook.md`.

<!-- End of the generated block. -->

## User-facing prose follows the declared sentence and paragraph budgets. {#prose-budgets}

Derived from this contract’s Rules and Local adaptations.

## A step begins with an active imperative. {#imperative-steps}

Derived from this contract’s Rules and Local adaptations.

## Commands and identifiers a reader may copy are formatted as code. {#copyable-code}

Derived from this contract’s Rules and Local adaptations.
