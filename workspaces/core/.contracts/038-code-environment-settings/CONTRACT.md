---
id: code-environment-settings
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Program settings

### Rules

Declare one settings module per program, optionally a folder of role files. Decode process arguments, variables,
configuration files, resource bindings and secrets there once into one named settings type. Declare each default
once there or in the declaration-only command model (042). Pass only validated values or subsets to consumers.

Runtime entries may receive raw configuration solely to forward to settings. Never forward alongside decoded inputs,
destructure raw bindings elsewhere or defer parsing through serialized text. List every inherited parent variable,
including decoded ones passed to children. Launchers may add values computed specifically for the child. Apply 034
to suppressions.

### Checks

Run `mise -C workspaces/core run lint` at the factory root. Confirm rejection of raw reads and types outside
registered paths. Trace defaults, parsing, binding handoffs and child inheritance, including launches omitting
environment options.

### Local adaptations

Register settings in `packages/node/rules/src/file-roles.ts`. Runtime `src/config.ts` owns database, model,
credential-keyring and sandbox settings. Server settings own public origin, GitHub OAuth, identity admission and
notification producer authentication. Sandbox service decodes Cloudflare bindings once.

Deploy defaults, secret references and recipient allowlists. Never overwrite runtime agents, workspace credentials,
notifications or grants. Integrations own subscriptions. Resolve credentials only at trusted use. Keep references in
durable records and arguments. Never pass resolved secrets to Pi durable arguments, results, model context or logs.

The CLI model owns flags and fallbacks including `MECHANE_ORIGIN`, `MECHANE_API_KEY` and `XDG_CONFIG_HOME`. Release
and checks use registered settings and child allowlists. Guest environments contain public execution settings and
only current grant credentials.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `node/no-process-env` (ST-31): enforced, `"error"`
- oxlint's restricted members (ST-31): enforced: `process.argv`, `process.execPath`
- oxlint's restricted members (ST-31): enforced: `node:process`, `process`
- ast-grep `raw-binding-read` (ST-31): enforced
- ast-grep `raw-environment-type` (ST-31): enforced
- ast-grep `raw-worker-environment` (ST-31): enforced

<!-- End of the generated block. -->

## An environment setting has a declaration at its owning runtime boundary. {#settings-boundary}

Derived from this contract’s Rules and Local adaptations.
