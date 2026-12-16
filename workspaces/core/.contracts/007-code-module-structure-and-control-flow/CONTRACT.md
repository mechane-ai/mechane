---
id: code-module-structure-and-control-flow
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Code module structure and control flow

Keep modules focused and named for their behavior, start every lowercase function name with a declared verb, and keep inputs, results, and control flow explicit.

### Rules

Give each module one understandable responsibility.
Name modules for the behavior or resource they own.
Name each function, type, and file, whether exported or not, and each stored or wire value, for the behavior or concept it stands for, never with a generic word alone such as `data`, `info`, `item`, `manager`, `handler`, or `script`.
A declared file role, such as `types` or `constants`, is not a generic name for a file that holds that role.
Write a generic stored or wire name or value that another system fixes, or that a released format keeps as `data-stored-and-shipped-formats` requires, only in the mapping that reads or writes it, such as a serializer rename that decodes an order's `item` field into `lineItem` or an enumeration member `LineItem` whose value is `'item'`.
A serializer rename or an enumeration member's declared value that keeps the external name is the allowed mapping; an owned field, type, or member that carries the generic name is not.
Do not create catch-all modules, such as `helpers`, `common`, or `misc`, that mix code of unrelated concerns.
A shared utilities module that holds only domain-free functions, one per file, as `code-shared-utilities` defines, and a test support folder that holds one helper or fixture per file, as `test-support-modules` defines, are not catch-all modules.
Create a module only when it has an actual responsibility; do not add placeholder files.
Split a module when the split reduces the context needed to understand a change, and keep cohesive code together when splitting would obscure its invariants.
Keep a helper that depends on its module's domain private to that module until another caller needs it.

Extract a helper only when it names a real concept, collapses real duplication, or isolates an independent operation, never just to shorten a block.

Pass inputs and return results explicitly instead of relying on hidden side effects or ambient mutable state.
State that one object or closure owns and changes only through its own functions, such as a cache field, is not ambient state.
Name intermediate values when nested calls hide the sequence, in code that `code-typescript-call-arguments` does not govern.
Name values for what they hold.

Never write by hand the parsing, validation, or provider integration that a maintained library provides; call the library and use its types.

Declare a list of verbs, such as `read`, `create`, and `settle`, and start every owned function, method, function-typed member, and function-valued constant whose name begins in lowercase with one.
Match that first word in every case style, such as `settle` in `settleInvoice` and `settle_invoice`, and configure the repository's lint to reject any other first word.
The list also holds predicate prefixes from `code-boolean-names`, `on` for event handlers such as `onSubmit`, `use` for hooks, and per-language constructor and conversion prefixes such as `new` and `into`.
List only verbs and these prefixes, never a noun or adjective such as `total` or `pending`, and no word that `code-spelled-out-names` replaces.
The verb rule skips names that begin in capitals, such as components, names the language defines, such as constructors, and the `main` function of `code-script-entry-points`.
Name an accessor, which reads as a property or returns a field, and a test fixture for their values, and a test titled by its name for its behavior.
Keep a name that an interface or framework fixes, such as a platform's `alarm` method, and suppress its finding as `code-lint-suppressions` requires, with a reason naming that system.
This contract's `assets/` folder ships a default verb list and lint rules that hold it, and a repository may add or remove verbs in its copy.

Violation: `function total({ invoice }: TotalInput)` and `const finishedResults: ReadResults = ({ run }) => ...` name functions for the values they return.
Allowed: `computeTotal({ invoice })`, `readFinishedResults({ run })`, `isPaid({ invoice })`, `onSubmit`, `useInvoices`, an `InvoiceRow` component, and an accessor `get total()`.

### Checks

Read a representative changed call from entry to result: can its inputs, effects, result, error path, and owner be understood without following a chain of forwarding helpers?
Compare that call before and after the change and confirm the caller needs no more local context than before.
For each new module or helper, name the behavior it owns and the concept, duplication, or independent operation that justifies it.
Search changed paths for catch-all module names, generic names, and helpers with a single caller.
Review owned function names against the verb list and the predicate prefixes.
For each generic stored or wire name or value that another system or a released format fixes, does it appear only in the mapping that reads or writes it, while owned code uses a name for its concept?
Run the repository's formatter, linter, and type checks; they establish layout and types, not readability.

### Local adaptations

Review generic names against `deniedIdentifiers`.
Effect is the maintained library for validation, through Schema, and for failures, resources and concurrency.
For owned operations, review named inputs under contract 019. Tenet's `typescript@2#named-arguments` checks
multiple independent inputs during assessment. Callback signatures follow their receiving interface.
Contract 010 disables type-aware lint on product source. Review truthiness tests and conditions the types already
decide, such as `node.regex !== undefined` on a required field. The registry exercises the nursery rule
`typescript/no-unnecessary-condition` on typed examples.
oxlint `no-use-before-define` rejects a class read before its declaration, and lets an exported function's private helpers follow it.
Review forwarding helpers for a real responsibility, such as binding a store client or preserving an operation’s access type.
oxlint `new-cap` with `capIsNew` off rejects `new` on a name that starts in lower case, such as `new plantCap()`, while a capitalized function such as `Schema.Struct` is called without `new`; 029's `externalNames` keeps its name and option out of the banned words.
oxlint `no-bitwise` rejects bitwise operators. Scoped suppressions permit the smoke's private-file permission mask and the guest's UTF-8 continuation-byte mask.
oxlint `unicorn/no-array-callback-reference` is off by decision under contract 111's SC-03: a typed callback const states the parameters it reads, and TD-01 gives an owned function no second positional parameter.
Use `DateTime.nowUnsafe()` for the Effect clock (EF-17). Review direct date construction.
The `loop-recursion` rule detects direct self-calls by name. Review indirect recursion separately.
Browser presentation may read the native clock for ephemeral interaction deadlines, such as delayed placeholders.
It does not introduce Effect just to time a visual transition. Displayed record times still arrive as explicit inputs
under contract 072; backend domain timestamps retain the clock rule.
Apply contract 064 when nested calls obscure execution order. Review each extraction for a distinct responsibility.

A name another system fixes, or that a shipped format keeps, appears only in the mapping that reads or writes it.
`renamedWireStruct` and `PAGE_RENAMES` map a `/api/v1` key that `wireKey` cannot derive, and a closed-set member's value holds a header's name, such as `HttpHeader.XSessionId`'s `'x-session-id'`.
A store's SQL text stays in its records function, and an outbound request has its own mapping, such as `endUserPayload`, which writes the workspace's `endUserId` as OpenRouter's `user`.
Owned fields and members keep their concept's name.

The v11 verb-list additions are staged outside the current adoption baseline at commit 94f2d0f.
The shipped naming rules stay unloaded until their registry rollout establishes a shrinking baseline and handles runtime-fixed names.
The existing glossary, banned words and helper rules continue to govern names.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `deniedIdentifiers` `common`, `data`, `endpoint`, `handler`, `helpers`, `info`, `item`, `manager`, `misc`, `script`; `functionParameters` 3.
- ast-grep `native-owned-name` (NM-06): enforced
- oxlint `typescript/strict-boolean-expressions` (TD-08): enforced in phase A, `["error",{"allowString":false,"allowNumber":false,"allowNullableObject":false,"allowNullableBoolean":false,"allowNullableString":false,"allowNullableNumber":false,"allowNullableEnum":false,"allowAny":false}]`
- oxlint `typescript/no-unnecessary-condition` (TD-08): enforced in phase D, `["error",{"allowConstantLoopConditions":"only-allowed-literals"}]`
- ast-grep `loop-recursion` (EF-18): enforced in phase F3
- oxlint `no-use-before-define` (ST-29): enforced in phase A, `["error",{"functions":false,"classes":true,"variables":false,"typedefs":false,"ignoreTypeReferences":true}]`
- oxlint `new-cap` (007): enforced in phase D, `["error",{"capIsNew":false}]`
- oxlint `no-bitwise` (007): enforced in phase D, `"error"`
- oxlint's restricted members (EF-17): enforced in phase F5: `Date.now`, `DateTime.now`, `Clock` of `effect`

<!-- End of the generated block. -->

## Each module owns one understandable responsibility. {#module-responsibility}

Derived from this contract’s Rules and Local adaptations.
