---
id: package-layers
kind: boundary
owner: mechane
topology: dependencies.json
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/package.json"
  - "dependencies.json"
  - ".dependency-cruiser.cjs"
  - "tsconfig.*.json"
---

# Package layers

Keep each package to its layer and lane, declare it once in dependencies.json, and import another only through its entry point.

### Rules

The runtime and build programs form one Bun workspace of private `@mechane` packages and published `@mechane-ai` libraries. The native OpenTofu provider is an independent Go module under `infrastructure/provider`; HCL installation modules live under `infrastructure/modules`. These infrastructure components do not import runtime implementation packages.
`dependencies.json` declares each member once: what it owns; its `layer`, from 0 for vocabulary through configuration, wire, platform, adapters, domain and surfaces to 7 for entries; its `lane`, `shared` for code that runs in the Worker, in Bun and in Node, `worker` for the Workers runtime, `node` for Node and Bun programs, and `browser` for the Console; its `dialect`, `data`, `plain` or `effect`; its `kind`, the template its package follows; and its `criterion`, the boundary that admits it: `state`, `closure`, `reuse` or `program`.
`consumers`, when present, names the only members that may import it, and `confines` names the third-party packages that only it and the other members naming them may import.
A member imports another only when that member sits in a strictly lower layer of a lane its own lane imports, `shared` from every lane, `worker` from the worker lane, `node` from the node lane, and `browser` from the browser lane, and its `consumers` allow it.
Import only through a source target declared in that member's exports map, normally `src/index.ts`. No two members of
one layer import each other and no package cycle can form.
Each package declares the members it imports in its own `package.json`, by `workspace:*`, and nowhere else.
Dependency ownership checks inspect `dependencies`, `devDependencies`, and `peerDependencies`; a peer declaration
cannot bypass the same package boundary.
The shared lane imports no Node module, and only the worker lane imports the modules the Workers runtime provides.
`@mechane/control-store` owns Postgres control authority, policy, grants, budget reservations, capacity, and the control
outbox. `@mechane/runtime` owns MechObject and its single Pi Harness, notification admission, native tools, model
accounting, and explicit Console publication. External chat adapters belong to their integration owner under contract 125.
`@mechane/server` owns Worker HTTP composition, authentication, assets, and bounded delivery between durable owners.
The server imports the runtime; the runtime never imports the server. Native SDK dependencies stay within their
explicit owners and browser or shared-schema consumers. No Node application host or Workflow engine remains.
`@mechane/sandbox` owns authenticated environment ingress, command execution, and machine lifecycle. Its private
store and the guest own compute receipts and file checkpoints without importing the agent runtime. The production
server and both local hosts use the same compiled Worker entry and the same Sandbox library.
Production code never imports `packages/node/smoke/src` or `packages/node/testing/src`.
Each member is a row of the strict standard's package map, at `packages/<lane>/<name>`; the root, `@mechane/core`, holds only tool pins and product tasks, no source.
A folder becomes a package only for a real state, runtime dependency, public interface, independent consumer, or executable boundary. Source size does not require a package split. Declare each accepted member and its actual ownership in `dependencies.json`.

Declare each HTTP operation once in `@mechane/protocol`; the server's router and the client derive from the catalog, and each CLI command names the operations it calls.
The browser pages `/device` and `/auth/github/callback` are not operations: `@mechane/server` serves them as HTML, and `@mechane/protocol` names their paths, the approval page's query and form, and GitHub's OAuth wire, which the stack's local GitHub and the smoke's browser use too.
The install script `/install.sh` and release files below `/cli/` are read-only HTTP surfaces owned by `@mechane/server`. Settings compose their source from the installation’s immutable public release origin, or the local `RELEASES` bucket. `@mechane/protocol` owns paths, target names, manifests and release stamps. Release files are not JSON operations, but their failures use the same public error response boundary.
Add a package only with its first real code, and add its edge to its `package.json` in the same change as the first import that needs it.

Violation: `@mechane/client` imports `node:fs` to read a credential file, which the Worker cannot load.
Allowed: `@mechane/cli` reads the credential file in its settings module and passes the decoded key to `@mechane/client`.

### Checks

From the factory root, run `mise run contracts:assess` and inspect `universal@1#module-dag` for violations of the
package map. Tenet reads the map from this workspace and checks the manifest and source edges.

From `workspaces/core`, run `mise run checks`; its boundaries check cruises once with dependency-cruiser, whose rules the registry generates from `dependencies.json`, one `layer:` rule for each member, one `lane:` rule for each lane's runtime modules and one `confine:` rule for each confined package, and it holds each import between members to the importer's `package.json`.
For each new edge, does the depending package need the dependency's own concept, or does the code belong in the lower package?

### Local adaptations

The `browser` lane owns the Console's React application and generic UI packages. Its ownership and dependency edges
are declared in `dependencies.json`; contract 113 describes the browser package map.
The exact Console build files `packages/browser/console/vite.config.ts` and
`packages/browser/console/worker-licenses.ts` run under Node through Vite's bundled configuration loader. They keep
the existing Bundler-mode typecheck that matches that loader, and the registry confines imports of either to those
build files. The license helper reads upstream legal text with Node's filesystem API and updates the build's emitted
notice asset through the public plugin lifecycle; browser runtime modules cannot import it.
The direct `ui/tokens` definition export follows the compiler-required exception in contract 114.
Declared export resolution preserves the layer, lane, consumer, and confined-dependency rules.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `laneImports` `shared` [`shared`], `worker` [`shared`, `worker`], `node` [`shared`, `node`], `browser` [`shared`, `browser`]; `sourceFolders` `src`, `scripts`, `.storybook`, `vite.config.ts`; `memberSourceFolders` `@mechane/agent-slot` [`src`, `testing`], `@mechane/cli` [`src`, `scripts`, `testing`], `@mechane/console` [`src`, `scripts`, `.storybook`, `vite.config.ts`, `worker-licenses.ts`], `@mechane/distribution` [`src`, `testing`], `@mechane/guest` [`src`, `testing`], `@mechane/managed-store` [`src`, `testing`], `@mechane/runtime` [`src`, `testing`], `@mechane/sandbox` [`src`, `testing`], `@mechane/sandbox-egress` [`src`, `testing`], `@mechane/server` [`src`, `testing`, `build`]; `libraryExports` `.` ./src/index.ts.
The generated configurations carry `definitionExports`.
- dependency-cruiser family `layer` (ST-02): enforced in phase E: Import another member only through the entry point of a member in a lower layer that its lane and consumers allow, such as `@mechane/protocol` in `@mechane/client`
- dependency-cruiser family `lane` (ST-02): enforced in phase E: Import Node's modules only outside the shared lane and the Workers runtime's only in the worker lane, such as `node:path` in `@mechane/cli` and `cloudflare:workers` in `@mechane/mech`
- dependency-cruiser family `confine` (ST-04): enforced in phase E: Import a confined package only in a member whose `confines` names it, such as `cookie` in `@mechane/pages`

<!-- End of the generated block. -->

## The dependency graph keeps runtime packages independent of infrastructure implementation. {#runtime-independence}

Derived from this contract’s Rules and Local adaptations.
