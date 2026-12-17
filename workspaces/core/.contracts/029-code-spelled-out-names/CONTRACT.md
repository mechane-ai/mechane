---
id: code-spelled-out-names
kind: package
owner: mechane
governs:
  - "**/*.ts"
  - "packages/browser/**/*.tsx"
---

# Spelling and vocabulary

### Rules

Use one `wordReplacements` vocabulary across languages. Review every declared name, including fields, destructuring,
callbacks, generic and mapped keys, enum members and schema keys. Split compounds in every case style. Spell out
abbreviations and normalize variants, including `folder` for dir and `configuration` for config. Preserve language
words, `acronyms.txt`, max/min and 063 unit suffixes. Apply declared length limits to generator inputs too. Only
declared generated and copied source paths are exempt.

External reads are unrestricted. Preserve fixed declarations only at their interfaces. Keep shipped and stored names
through serializer renames or 034 suppressions naming the system. Never remove a word or add a one-off exemption to
pass.

### Checks

Check compounds, lengths and external names, including acronym case after digits. Look for missing replacement
words, unjustified exceptions, removed entries and unnamed systems in suppressions. Verify browser cases with `mise
-C workspaces/core run lint` from the factory root.

### Local adaptations

Contract 010 uses review for word and length rules. Allow unused `_` and single-capital type parameters. Keep `args`
and `params` for Node and catalog vocabulary. Check `externalNames`, including XDG `configHome`, Pierre Highlights
and TypeScript `newText`, Pi Environment `createTempDir` and `createTempFile`, and json-render `props` and `spec` in
shared presentation. Use `mise run rename -- <from> <to>` at the factory root to update every reference (NM-04/05).

Keep v11 get/fetch/load renames, acronym casing, generic-name ban and additional shadowing checks deferred at
94f2d0f. Leave shipped assets unloaded until baselined with external interfaces preserved. Review read/find/list for
single, conditional and multiple lookups and treat an accessor keyword separately.

Under the November 5, 2026 UI adoption, `id-match` checks browser declarations and aliases. Use PascalCase
components and types, camelCase ordinary values and functions, UPPER_CASE fixed shared constants. Review descriptive
names and the same minimum length. Reserve x/y for chart coordinates. Preserve React props, ref and ComponentProps
and native, StyleX and chart names. No server blacklist expansion into TSX.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `identifierLength` `min` 2, `exceptions` [`_`], `checkGeneric` false; `browserProperties` never; `externalNames` `createDir`, `listDir`, `openDirReader`, `createTempDir`, `createTempFile`, `configHome`, `ConfigHome`, `CONFIG_HOME_FALLBACK`, `CONFIG_HOME_VARIABLE`, `XDG_CONFIG_HOME`, `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0`, `GIT_CONFIG_VALUE_0`, `GIT_CONFIG_KEY_1`, `GIT_CONFIG_VALUE_1`, `GIT_CONFIG_KEY_2`, `GIT_CONFIG_VALUE_2`, `MECHANE_LOCAL_STATE_DIR`, `NODE_ENV`, `LANG`, `GlobalProps`, `new-cap`, `capIsNew`, `new_sqlite_classes`, `newName`, `newText`, `newContext`, `newPage`, `props`, `spec`; `wordReplacements` `addr` address, `arr` array, `attr` attribute, `buf` buffer, `calc` calculation, `cb` callback, `cfg` configuration, `conf` configuration, `config` configuration, `configs` configurations, `ctx` context, `cur` current, `desc` description, `dir` folder, `dst` destination, `elem` element, `env` environment, `err` error, `evt` event, `ext` extension, `fn` function, `hdr` header, `idx` index, `impl` implementation, `len` length, `mgr` manager, `mod` module, `msg` message, `num` number, `obj` object, `op` operation, `opts` options, `org` organization, `pkg` package, `pos` position, `prev` previous, `proc` process, `prop` property, `props` properties, `ref` reference, `repo` repository, `req` request, `res` response, `resp` response, `ret` result, `seq` sequence, `sig` signature, `spec` specification, `src` source, `str` string, `tmp` temporary, `tx` transaction, `txn` transaction, `util` utility, `utils` utilities, `val` value.
- oxlint `id-match` (029): enforced, `["error","^(_|[a-z][A-Za-z0-9]*|[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)$",{"onlyDeclarations":true,"properties":false}]`
- oxlint `no-underscore-dangle` (029): enforced, `["error",{"allow":["_tag"]}]`

<!-- End of the generated block. -->

## A name uses the declared domain vocabulary and spelling. {#declared-spelling}

Derived from this contract’s Rules and Local adaptations.
