---
id: code-measured-value-names
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Code measured value names

End the name of every numeric limit, duration, and bound with a declared unit, counted noun, or unitless measure that the repository's lint enforces.

### Rules

Include the unit in the name of a limit or duration whose type does not carry it.
Declare a list of unit suffixes, such as `Ms`, `Seconds`, `Bytes`, `Chars`, and `Usd`, and spell each one the same way in every language of the repository, changing only its case, such as `timeoutMs` and `timeout_ms`.
Declare a list of measure words, such as `timeout`, `deadline`, `delay`, `interval`, `limit`, `size`, and `budget`, and a list of counted nouns and unitless measures, such as `Attempts`, `Pages`, and `Ratio`.
Configure the repository's lint to reject a numeric constant, variable, field, class field, parameter, or schema key whose last word is a measure word or whose first word is `max` or `min`, unless its last word is a listed unit, counted noun, or unitless measure, such as `maxAttempts`.
Add to the lists only a unit, a counted noun, or a unitless measure, never a word that names neither, such as `Value` or `Amount`.

A value whose type carries its unit, such as a duration, a date, or a named unit type, needs no suffix.
Convert a value to another unit only into a name that carries the new unit, such as `timeoutMs = timeoutSeconds * MILLISECONDS_PER_SECOND`.
Write a name that another system fixes, such as a library's `timeout` option or a wire field, only in the call or mapping that meets that system, map it there to or from a name or type that carries its unit, and suppress any finding that remains as `code-lint-suppressions` requires, with a reason that names that system.
Keep the external name of a stored or shipped field that the repository owns, as `data-stored-and-shipped-formats` requires, through a serializer rename where one exists and otherwise with a suppressed finding.
Exempt generated files and copied third-party source from these rules by a declared path pattern, and map each limit or duration they carry to a name or type that carries its unit where owned code first reads it.

Violation: `const UPLOAD_LIMIT = UPLOAD_LIMIT_MEBIBYTES * BYTES_PER_MEBIBYTE` is compared with a body's byte length, and its name does not say bytes.
Allowed: `UPLOAD_LIMIT_BYTES`, `timeoutSeconds`, `maxAttempts`, and a `retryDelay` whose type is a duration.

### Checks

Run `mise -C workspaces/core run lint` from the factory root for bound order and raw numeric and time types.
For each numeric limit or duration that the lint cannot see, such as one returned by a call, does its name or its type carry its unit?
For each value a change converts to another unit, does the new name carry the new unit, and does the flow keep one unit as `data-and-apis` requires?
Does the change add a list entry that is neither a unit, a counted noun, nor a unitless measure?
For each suppression of this rule that a change adds, does its reason name the system that fixes the name?

### Local adaptations

The measure words are `measureWords`; the units and the counted nouns are the word lists `units.txt` and `counted-nouns.txt` in the registry's `src/vocabulary`, which any change may extend.
Review numeric names ending in a measure word or starting with `max` or `min` for a listed unit or counted noun.
A duration that Effect's `Duration` type carries, such as `STARTUP_TIMEOUT`, needs no suffix.
A bound names its subject first, as `<SUBJECT>_MAX_<UNIT>`, such as `EXECUTION_MAX_BYTES`, or `<SUBJECT>_MAX` for a `Duration`, such as `WAIT_MAX`: ast-grep `bound-order` rejects a declaration named `MAX_…`.
`Micros`, `Tokens`, `Bytes` and `Sequence` in `@mechane/protocol` brand a non-negative integer: the protocol's money, token counts, omitted output bytes and event places decode under them, and arithmetic re-enters a brand through its `make`. `Chars` lands with its first field.
The `raw-money-number` rule checks measured fields for raw numbers. The `raw-time-number` and `raw-time-schema`
rules check time fields and schemas. Keep milliseconds in the encoded form and pass a `Duration` to `waitFor`
and `settlesWithin`.

Native SDK and database fields retain their published numeric units under contract 111. Keep unit meaning clear
at an owned boundary without wrapping every timestamp, duration, or amount in Effect-specific types.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `measureWords` `timeout`, `deadline`, `delay`, `interval`, `limit`, `size`, `budget`, `duration`, `grace`, `allowance`, `cap`, `lifetime`, `window`, `ttl`, `age`, `period`, `threshold`.
- ast-grep `bound-order` (NM-08): enforced in phase D
- ast-grep `raw-money-number` (TD-15): enforced in phase F2
- ast-grep `raw-time-number` (TD-16): enforced in phase F5
- ast-grep `raw-time-schema` (TD-16): enforced in phase F5

<!-- End of the generated block. -->

## A measured value names its unit when its type does not carry it. {#measurement-units}

Derived from this contract’s Rules and Local adaptations.
