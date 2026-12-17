---
id: api-typescript-request-paths
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Request paths and structured strings

### Rules

Give every requested, served, linked or compared URL path and query one stateless operation builder, including
external APIs, tests and fakes. Pass all variable parts as typed named fields in one call. Return the entire layout
last. No ad hoc templates at callers, chained accumulation, concatenation, appended segments or query text. Resolve
via `new URL(path, origin)` with configured origin.

Accept raw text. Percent-encode each path segment separately with `encodeURIComponent`, preserving separators.
Decode each segment on receipt. Encode named query fields through the schema then `URLSearchParams`. Derive served
patterns and typed calls from one declaration. The protocol catalog and client `requestUrl` provide that builder.

SC-10 assigns parsed strings to their route, layout or external client owner even with one caller. Use a named
builder ending in Path, Url, Query, Key, Name, Ref, Glob, Specifier, Header, Authorization or Control. Include
storage and composite keys, object names, git revisions, structured headers and module specifiers. Use `node:path`
join for filesystem paths. SQL stays whole in store functions.

### Checks

Run `mise -C workspaces/core run lint` from the factory root. Check rejection of inline slash templates and
concatenation in production and tests. Trace every layout to one owner. Inspect named parameters, segment encoding,
query construction, origin joins, appended text and shared server declarations, including cases lint misses. Require
declared generated paths and 034 suppressions.

### Local adaptations

ST-18, SC-04 and SC-06 use one behavior file per builder with private helpers, no requests or configuration reads,
and named public re-export across packages. No constants file or namespace. `inline-path-string` checks returned
templates by builder name and rejects path concatenation, skipping prose with spaces. Leave the shipped `-paths`
matchers unloaded (AS-02). They miss these builders and report unrelated generated text.

D9 permits fixed external endpoints beside a sole native client or fake handler, including fixed origins. Share
GitHub authorization paths through protocol `GitHubPath`. Keep service health beside the startup probe. Without
`@mechane/client`, resolve a parameterless operation’s declared path against its origin, including stack startup,
raw smoke bursts and live verification. Guest and launcher builders belong in `@mechane/sandbox-wire`. Their servers
split and decode using the same `GuestSegment` set.

Native single-use data keys, digest inputs and repository slugs follow 111. Shared layouts and all network and
filesystem paths retain builders.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `inline-path-string` (SC-10): enforced in phase F2
- ast-grep `native-inline-request-path` (SC-10): enforced in phase F2

<!-- End of the generated block. -->

## The declared route owner supplies the request path used by its producers and consumers. {#route-owner}

Derived from this contract’s Rules and Local adaptations.
