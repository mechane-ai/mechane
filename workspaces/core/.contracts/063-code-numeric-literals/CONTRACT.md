---
id: code-numeric-literals
kind: package
owner: mechane
replaces:
  measurement-units: ["code-measured-value-names#measurement-units"]
governs:
  - "**/*.ts"
---

# Numeric literals and measured values

### Rules

Give each number a meaningful named declaration under 008. Use module constants, one literal each. Gratuitous digit
names such as `SIXTY` fail. Derive quantities from named constants, never two literals or a precomputed result. Keep
counts and character or token limits as single literals. Use builders for embedded numbers and members for closed
sets, including `HttpStatusCode` (014).

Only -1, 0 and 1 may stay bare generally. Other numbers may stand as whole property values (including assignments
and markup attributes), enumeration values, array or type indices, or a type alias’s whole value or union member.
Use aliases elsewhere in types. Parameters, defaults and mutable bindings grant no exception. Apply this to
constants files, smoke and support alike.

Name numeric limits, durations and bounds with units, counted nouns or unitless measures unless their types supply
the unit. Spell units consistently across languages apart from case. Convert into a name carrying the destination
unit. Confine externally fixed names to the call or mapping and translate at first read, including generated or
copied inputs. Preserve shipped and stored keys with serializer renames or, where unavailable, 034 suppressions
naming the imposing system.

### Checks

Run `mise -C workspaces/core run lint` from the factory root for bound order and raw money and time fields and
schemas. Review unreported literals including markup children, radices and keys. Reject test exemptions, disguised
arithmetic, digit names or missing units even on call results. Check unit forms, consistent flow under 048,
conversions, suppressions and every new vocabulary entry.

### Local adaptations

Check numeric constants, variables, fields, parameters and schema keys ending in `measureWords` or starting with
max/min against `src/vocabulary/units.txt` and `counted-nouns.txt` in the registry. Extend only for real units,
counted nouns or unitless measures. Put the subject first, as in `EXECUTION_MAX_BYTES` or `WAIT_MAX` for a Duration.

Protocol `Micros`, `Tokens`, `Bytes` and `Sequence` decode nonnegative money, token counts, omitted bytes and event
positions. Re-enter the brand through `make` after arithmetic. Introduce `Chars` with its first field.

SC-11 accepts one unit call as the entire module constant or constant table property. Use the largest whole
`Duration` unit, convert with `Duration.toMillis` at API, schema or wire boundaries and keep milliseconds encoded.
Reserve `Ms` for wire fields and columns. Pass Duration to `waitFor` and `settlesWithin`. From one kibibyte use one
literal count times the records package’s `BYTES_PER_KIBIBYTE` or `BYTES_PER_MEBIBYTE`. Never nest unit calls.
Native SDK and pg interfaces retain published units and Dates with explicit conversions, without compulsory Effect
wrappers (111).

Only a const directly in an exported module `MIGRATIONS` array callback may also hold a single literal as its
complete value so the step hash covers the guard. No nested helpers, other arrays or functions, arithmetic,
arguments or comparisons qualify. No test, generated or copied paths are exempt here. Leave the shipped oxlint
config unloaded because it rejects unit forms, permits 2 and exempts test support. Review bare literals directly.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `measureWords` `timeout`, `deadline`, `delay`, `interval`, `limit`, `size`, `budget`, `duration`, `grace`, `allowance`, `cap`, `lifetime`, `window`, `ttl`, `age`, `period`, `threshold`.
- ast-grep `bound-order` (NM-08): enforced in phase D
- ast-grep `raw-money-number` (TD-15): enforced in phase F2
- ast-grep `raw-time-number` (TD-16): enforced in phase F5
- ast-grep `raw-time-schema` (TD-16): enforced in phase F5

<!-- End of the generated block. -->

## A numeric limit has one named declaration where the code standard requires it. {#named-limits}

Derived from this contract’s Rules and Local adaptations.

## A measured value names its unit when its type does not carry it. {#measurement-units}

Derived from this contract’s Rules and Local adaptations.
