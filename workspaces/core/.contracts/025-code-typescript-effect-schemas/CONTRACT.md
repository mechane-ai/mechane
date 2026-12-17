---
id: code-typescript-effect-schemas
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Boundary schemas

### Rules

Decode requests, settings, storage, process messages and model output before use. Treat JSON, HTTP bodies and
unknown or unconstrained fields as unknown until validated. Return the boundary’s typed failure on decode errors. No
unchecked assertions or defaults.

Declare an Effect schema once in PascalCase without a Schema suffix. Immediately derive its same-name alias, as in
`type Invoice = typeof Invoice.Type`. Use that alias everywhere. Closed-set fields may inline a schema using the
set’s type. A schema class supplies its own type where permitted by 020. Name derived guards and decoders in
camelCase.

Use Effect through common validator interfaces. Reject unknown owned fields with `onExcessProperty: 'error'`
including framework parse options, subject to the compatibility limits below. Declare extensible foreign payloads
with unknown rest fields. Reserve other libraries for named consumers that require them. Follow 034 for
suppressions.

### Checks

From the factory root run `mise -C workspaces/core run typecheck` and `mise -C workspaces/core run lint`. Check
camelCase schema declarations, inline derived types and missing strict decode options against adoption scope. Trace
each boundary to its decoder, alias and encoder. Identify every other validator’s consumer and the owner of each
strict or loose payload. Require migration or count evidence before a reader rejects previously accepted data.

### Local adaptations

Effect owns domain operations, CLI inputs, configuration and application records, including native document
contents. Use `wireStruct` and `renamedWireStruct` through the declared server and shared-client operation and
encode typed outputs with the declared encoder. Decode every returned row in its store.

Enforce strictness on new owned commands and configuration. Preserve declared tolerant domain responses. No blanket
narrowing of stored or shipped readers without 047 compatibility and preservation evidence. Foreign providers may
add fields.

AI SDK tools and json-render presentation catalogs use native Zod in Worker runtime and shared presentation. Apply
catalog bounds before saving or rendering complete specs. Use upstream types and validators for native messages,
tool parts and stream chunks. Pi owns opaque IDs and its public task, tool, document and inbox formats. Derive types
once. No mirror serializers or schemas and no validator exception for unrelated endpoints in the same file.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `jsonBodies` `shared` [`Body`], `worker` [`Response`, `Request<CfHostMetadata = unknown, Cf = CfProperties<CfHostMetadata>>`, `R2ObjectBody`], `node` [], `browser` [`Body`].
- oxlint's restricted members (TD-22): enforced in phase F2: `Schema.decodeUnknownOption`
- oxlint's restricted members (EF-16): enforced in phase D: `Schema.encodeEffect`, `Schema.encodeUnknownEffect`
- ast-grep `decode-or-die` (EF-16): enforced in phase D
- ast-grep `schema-alias` (TD-12): enforced in phase D
- ast-grep `encode-sync` (EF-16): enforced in phase D
- ast-grep `encode-keys-outside-records` (CP-06): enforced in phase F2
- ast-grep `store-row-decode` (TD-22): enforced in phase F2
- ast-grep `bare-string-schema` (TD-26): enforced in phase F2
- ast-grep `json-type-argument` (TD-11): enforced in phase C2

<!-- End of the generated block. -->

## A domain boundary decodes its input with the declared schema before reading it. {#schema-decoding}

Derived from this contract’s Rules and Local adaptations.
