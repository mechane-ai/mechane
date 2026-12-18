# Working on mechane

Spell the product names `mechane` and `mechane elements` in lowercase, including headings and sentence starts. Use the
declared spelling of code identifiers and configuration keys.

Read [repository contracts](.contracts/index.md) and [product contracts](workspaces/core/.contracts/index.md) before
changing code. The product lives in `workspaces/core`. Its rule registry generates config and contract enforcement
blocks; edit the registry instead of generated files. For recurring mistakes,
[fix the shared default](workspaces/core/skills/fix-shared-defaults/SKILL.md).

Use [Tenet](.agents/skills/tenet/SKILL.md) and [contract curation](.agents/skills/tenet-contract-curation/SKILL.md). Run
`mise run contracts:check` offline. Follow the
[sensitive change review](.agents/skills/tenet/SKILL.md#sensitive-change-review) before merging. Only sensitive changes
require a local paid Tenet review. CI uses offline Tenet checks.

## Commands

Follow [setup instructions](README.md#start) on fresh checkouts. Run pinned tools through mise from the root:

- `mise run setup` installs locked dependencies.
- `mise run check:static` checks source; `mise run check` adds runtime builds and smoke checks.
- While editing, use `mise -C workspaces/core run check:ui` for Console work or
  `mise -C workspaces/core run check:quick` for other source changes, then run a focused test.
- Reserve `mise run check:fast` for affected integration checks. It may start containers.
- `mise run fix` regenerates config and applies fixers.
- `mise run dev` starts the local fixture with reload; `mise run start` runs a retained installation from source.
- `mise run dev -- reset --confirm` deletes an inactive local installation after shutdown.
- `mise run mechane -- --help` runs the CLI from source.
- `mise -C workspaces/core run TASK` runs a product task.

Follow the [local guide](workspaces/core/packages/node/stack/README.md) for prerequisites, qualified celld identity, and
resource lifetime. Local tests use the compiled Worker, real durable storage, Docker guests, and TLS Postgres.

## Ownership

Pi owns durable agent progression through its public APIs. mechane owns notification admission, current authorization,
explicit publications, and effect receipts. Postgres owns shared control data. Sandbox storage and guests own machine
operations and committed files. Follow the
[runtime contract](workspaces/core/.contracts/124-durable-agent-runtime/CONTRACT.md); keep one execution owner and
preserve actual history, context, credentials, and files through migrations.

Declare domain operations once in the shared protocol. Keep the protocol and client runtime-neutral. Add package members
to `dependencies.json` and dependency edges to their manifests with the first consumer.

Use Effect Schema for domain boundaries and native schemas at SDK boundaries. Keep SQL in its store and errors explicit.
Do not wrap native Promises or callbacks in Effect for style. Keep credentials out of task state and inspection output.
Public replies and reactions require explicit tools.

## Checks and delivery

Retain checks for consequential failures under [test curation](.contracts/001-test-curation/CONTRACT.md). Preserve smoke
coverage and follow approval requirements before changing the scenario catalog. Repository checks call no paid models or
cloud accounts.

Runtime candidate acceptance runs its coverage profile against one immutable build. The full catalog remains available
locally and on demand. Promotion reuses qualified bytes. Cached development results do not replace final acceptance.

Keep secrets and installation state outside source. Publishing artifacts, live product model runs, and deploying
services require explicit operator authorization.
[Installation ownership](workspaces/core/.contracts/112-installation-ownership/CONTRACT.md) separates infrastructure
from runtime records. Record task-owned resources and release only them after final use. Preserve required legal
attribution in independently buildable contributions.
