---
id: code-typescript-entry-points
kind: package
owner: mechane
governs:
  - "licenses/*.js"
  - "**/*.ts"
  - "**/*.tsx"
---

# Package entries and notices

### Rules

Expose library APIs through named value and type re-exports directly from the declaring files (008, 023), for
example `export type { Order } from './types.ts'`. Keep only those and comments in an entry. No declarations,
registries, tables, import-then-export, namespace or wildcard forms. Never re-export elsewhere or give a file its
sibling folder’s name.

Export functions directly. Reject objects used only for fixed-name calls, whether defined inline or gathered.
Computed dispatch tables, interface implementations and factories returning functions that close over dependencies
remain valid.

A runtime, framework or compiler may dictate declarations or exports only where it loads or requires them. Exempt
generated and copied third-party sources only by declared pattern outside export maps. An index generated from
authored files remains covered. Follow 034 for suppressions.

### Checks

Run `mise run check` at the factory root. Confirm each listed prohibition fails, including default exports, and
every exact exports-map source or build target resolves to a checked entry. Inspect required exports against their
loader, exported object uses and all exemptions. Reject reduced severity, disabled rules or lost paths. Compare each
deployed notice with its upstream text and check that its legal comment is the entire asset.

### Local adaptations

ST-09 recognizes only manifest exports, normally `src/index.ts`. No forwarding indexes elsewhere. Keep existing
indexes in live-release-only folders until covered by that smoke. Contract 114 governs compiler-loaded StyleX
definitions and 113 covers generated browser files.

The Worker exports Cloudflare’s bound HTTP and scheduled handlers and object classes by binding name. CLI, local
supervisor, builds and controlled database commands keep executable entries. Library imports never initialize
applications. Use ES modules except the required `.dependency-cruiser.cjs`. Layout checks sibling names. The
registry checks entry statements and re-exports and forbids namespace imports.

Keep canonical attribution and license text in deployed bundles through Worker imports of the exact listed
`licenses/*.js` paths. Wrap each notice in a legal comment without executable declarations or statements. Permit
only `noticeImports` for unassigned imports, including the declared stylesheet pattern.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `noticeImports` `../../../../licenses/apache-2.0.js`, `../../../../licenses/cfworker-json-schema.js`, `../../../../licenses/content-type.js`, `../../../../licenses/cookie.js`, `../../../../licenses/effect.js`, `../../../../licenses/eventsource-parser.js`, `../../../../licenses/jose.js`, `../../../../licenses/model-context-protocol.js`, `../../../../licenses/openai.js`, `../../../../licenses/partial-json.js`, `../../../../licenses/pi.js`, `../../../../licenses/pkce-challenge.js`, `../../../../licenses/semver.js`, `../../../../licenses/typebox.js`, `../../../../licenses/zod.js`, `**/styles.css`.
- oxlint `import/no-unassigned-import` (005): enforced in phase A, `["error",{"allow":["../../../../licenses/apache-2.0.js","../../../../licenses/cfworker-json-schema.js","../../../../licenses/content-type.js","../../../../licenses/cookie.js","../../../../licenses/effect.js","../../../../licenses/eventsource-parser.js","../../../../licenses/jose.js","../../../../licenses/model-context-protocol.js","../../../../licenses/openai.js","../../../../licenses/partial-json.js","../../../../licenses/pi.js","../../../../licenses/pkce-challenge.js","../../../../licenses/semver.js","../../../../licenses/typebox.js","../../../../licenses/zod.js","**/styles.css"]}]`
- oxlint `import/no-namespace` (ST-10): enforced in phase A, `"error"`
- oxlint `import/no-default-export` (005): enforced, `"error"`
- oxlint `import/no-commonjs` (005): enforced in phase D, `"error"`
- oxlint `import/unambiguous` (005): enforced in phase D, `"error"`
- ast-grep `entry-point-re-exports` (ST-10): enforced
- ast-grep `entry-point-statements` (ST-10): enforced

<!-- End of the generated block. -->

## A TypeScript index exposes its supported names through explicit re-exports. {#explicit-reexports}

Derived from this contract’s Rules and Local adaptations.
