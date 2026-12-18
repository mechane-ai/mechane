---
id: installation-ownership
kind: boundary
owner: mechane
governs:
  - "infrastructure/**"
  - "packages/shared/deployment/**"
  - "packages/node/distribution/**"
  - "packages/node/guest/image/**"
  - "packages/worker/server/**"
  - "packages/worker/runtime/**"
  - "packages/worker/control-store/**"
  - "packages/node/stack/**"
  - "packages/worker/sandbox/src/service/**"
  - "packages/worker/sandbox/src/capacity/runtime-transport.ts"
  - "docs/self-hosting.md"
  - "docs/operations.md"
---

# Installation ownership

Deploy immutable artifacts with one owner for each service, secret, and persistent resource.

### Rules

Build the Worker, Console assets, CLI, and controlled database commands from one declared source revision. Build the
guest from that source, or reuse an explicitly selected previously qualified guest archive only when the current generated
guest bundles, image recipe, installer, wrapper, licenses, modes, and platform match its recorded inputs.
Publish immutable artifacts with checksums and an explicit installation manifest. Operators consume those bytes;
deployment cannot rebuild product code or execute a checkout through an infrastructure provisioner.
Declare compatible provider version ranges in reusable modules. Pin exact reviewed provider releases in installation
roots and examples. An application-only change does not require a provider release when its provider interface is unchanged.

Image resource create and update must verify registry content and complete runtime image preparation for the exact
digest before accepting their state, including when the registry manifest already exists. Bound pending preparation
by the operation deadline and reject terminal errors, mismatched images and incomplete ready responses. Keep refresh
observational; a registry manifest alone does not establish runtime readiness.

Require build metadata, module and asset inventories, installation descriptors, and qualification evidence to agree
on version and public revision. Include original licenses, attribution, and dependency notices in the verified inventory.
Derive notices from actual build inputs; missing notices require reviewed, exact-version supplements.
Set guest bundle, executable, and notice modes in the image recipe so the declared unprivileged user can read or
execute them even when the build uses a private umask.

Build a candidate once, qualify its exact bytes and declared inputs, then promote those same bytes. Qualification
records identify their source, artifacts, configuration, guarantees, and retained evidence. A check-log hash alone is
not qualification. Verify every referenced digest before deployment. Do not treat a development preview as a release.
Bind guest inputs and image digests into the candidate receipt. Reuse verifies the selected prior qualification and its
evidence, copies that exact archive, and records the prior qualification identity. A missing or mismatched proof fails
the build; it never silently selects an image or treats guest environment metadata as compatibility authority.
Generate reports through package acceptance or explicit full local acceptance. Package inspection records
an empty runtime catalog and no recovery proof. Only full local acceptance exercises the complete catalog.
Never assemble evidence by hand.

Emit the current API catalog and exact applied migration ledger under contract 047. Retired protocol metadata does
not require a compatibility runtime. Preserve migration integrity and actual stored data through an explicit cutover.

Infrastructure owns service identity, routing, capacity, database roles, global settings, secret references, and
notification-producer recipient allowlists. Runtime APIs own principals, workspaces, definitions, credentials, grants,
notifications, explicit messages, and files. Integration services own platform subscriptions and delivery. An
infrastructure apply cannot seed or overwrite runtime records.

Give each resource one writer. One Cloudflare application Worker owns HTTP, static assets, MechObject, SandboxObject, MachineObject,
and EgressGateway exports. Postgres owns control authority; Pi within MechObject owns execution. Preserve existing
Sandbox namespaces and file buckets when changing the application owner. MachineObject owns disposable physical compute
under Cloudflare's Durable Object scheduling policy. The installation's aggregate machine limit is atomically enforced
in the control-store admission ledger in addition to per-workspace policy. Retain reservations until provider absence
is confirmed. A compute namespace cutover requires final file checkpoints and positive retirement of its former owner;
it cannot reset workspace ledgers or command receipts. Upload every declared
module and Console asset before activating the version. Configure no independent Node host, proxy engine, or World.
Enable `global_fetch_strictly_public` in the shared Worker deployment configuration so authenticated HTTP calls to the
canonical origin traverse its public route and can re-enter the same application Worker. A compatibility date alone
does not enable this routing behavior.

When a binding targets a declared live Durable Object class without an existing namespace, provision and bind it in
the qualified version's atomic deployment. Stage and verify updates to existing bound namespaces before exclusive
activation. Retain accepted version and observed deployment identities in provider state if later verification fails.
After an accepted upload, reconcile a temporarily invisible version with bounded reads, never another upload. A 404
with Cloudflare error 10071 does not establish that a recorded version was deleted; retain its identity on refresh.

For every intentional release create or update, explicitly request immediate Durable Object code adoption on the
exclusive deployment operation, including when its version is already active. After atomic new-namespace creation,
use its observed deployment identity to guard the immediate activation in the same operation. Keep this deployment-owned
policy separate from immutable version configuration. Require a successful acknowledgement of its write-only setting,
which applies to every exported class; traffic readback cannot establish it after a failed write. Confirm the acknowledged
deployment identity and exclusive version before reporting success.

Validate configured service origins as bare HTTPS origins before reading transport credentials. Reject user information,
paths, queries, and fragments. Local development may explicitly use a loopback HTTP origin with a port; guest-facing
local HTTPS uses a generated trusted root. Never disable TLS verification or bake a stack's certificate into an image.

Run the same Worker artifact locally and in production. The local supervisor starts separate celld application and
environment hosts so an application edit cannot destroy the guest. Source mode uses an explicit compiler graph watch;
artifact mode does not rebuild. Apply database migrations and runtime grants before replacing a local application
Worker. Keep its serving bundle if preparation fails, and restore it if the replacement fails readiness. After fencing
admission, an unavailable owner inventory permits shutdown only if Docker confirms this local host has no containers.
Application reload preserves the environment and guest. Environment and guest edits
require explicit source apply with admission fenced. Drain fresh files before replacing a machine that admitted writers.
Distinguish source apply
from same-byte recovery restart; never silently apply an old bundle as new source. Status identifies compiled and applied
builds. Readiness requires usable control storage and execution bindings, not only a listening port. Local Postgres uses
verified TLS and the restricted runtime role. PlanetScale is a hosted default, not a local or self-hosting requirement.

Protect persistent resources from accidental replacement. An execution-owner change requires fenced admission,
reconciled effects, positive retirement of the previous owner, and preserved files and credentials. Activate one owner.
Run only the migration or import that the actual stored data requires; completed cutover procedures are not recurring
release prerequisites. Migration and import do not grant authority or clear saved maintenance holds.

For a same-owner hosted image update, select the exact qualified digest for new allocations and preserve live guests.
Require canonical candidate recovery evidence and a hosted physical-loss proof bound to a qualified release before
enabling this rollout. An immediate replacement requires the current owner, allocation, physical machine, qualified
image, and committed file generation. Refuse replacement when any identity or recovery capability is unknown.

Let legacy guests finish on their original images. Before forcing retirement of any guest without qualified recovery,
require a fresh committed file checkpoint, actual provider retirement, and capacity release. Keep required callbacks
serving until retirement completes. Verify restored files after rollout. An uncertain Stop permits passive observation
while live files and capacity remain held.

Resolve secrets through the deployment secret store and settings boundary. Bind only runtime database credentials
to the Worker; migration credentials belong only to controlled operator commands. Manifests, public assets, logs, and
provider state contain references and fingerprints, never secret values. Keep operational evidence outside source.
API diagnostics may expose the method, path, status, numeric error codes, and validated request identifiers; never
emit request headers, query strings, bodies, or arbitrary response messages.
Sandbox maintenance failures identify their fetch, HTTP, body-read, or decode phase. Capture numeric response status
before response cleanup, validate any Cloudflare Ray identifier, and preserve the original failure if reporting fails.

Reconcile uncertain infrastructure writes through remote reads before repeating them. Bound rollout waits and report
incomplete rollout as failure. An empty plan proves convergence, not notification intake or agent behavior.

### Checks

Run builds, artifact verification, and infrastructure checks without cloud credentials. Verify the Worker module,
Console inventory, notices, source revision, current API catalog, migration checksums, and qualification inputs.
Mutate a referenced asset or evidence file and require verification to refuse it. Verify startup from the built guest
archive as its declared user.

Inspect namespace and resource plans for replacement. Reject unsupported bindings, secret-bearing descriptors,
decorated origins, inline migration credentials, and an unqualified candidate. Native provider version activation
must follow complete module and asset upload. Keep one provider writer and qualify repeat-deploy convergence.
Reject a staged version that binds an unprovisioned class, and verify atomic activation of the qualified version
preserves existing namespaces. Exercise a failed follow-up read and a lost upload response without losing accepted
resource identities or repeating the upload.
Exercise delayed version visibility, its deadline, and a subsequent refresh that preserves the accepted identity.
Inspect staged, atomic new-namespace, and already-active release paths for acknowledged immediate code adoption.
Reject a failed adoption write and a concurrent deployment even when readback shows the selected version at 100%.
After hosted activation, exercise current operations on an actor that was active before deployment; Worker readiness
alone cannot establish actor code adoption.

Reuse the retained scenario catalog for local source checks and exact-artifact acceptance. Exercise the shared public
operation path at each declared target; record target capabilities instead of treating a local provider as hosted proof.
After authorized cloud activation, verify serving artifact identity, health, readiness, and actual Console assets.
Run additional hosted or integration qualification when the changed boundary requires it. Notification delivery,
pending-input recovery, explicit tool communication, and genuine approval decisions retain their owning scenarios.
Local celld success does not establish workerd container or cloud parity.
Does every application and environment composition inherit the public-fetch flag from the shared deployment owner?
For changed routing or maintenance composition, exercise a hosted public sandbox request through the canonical origin
and observe its internal handler and result. Standalone workerd cannot qualify Cloudflare's own-zone routing behavior.
Record artifact identities, live resource readbacks, remaining uncertainties, and end-to-end receipts in the delivery
issue or pull request. For a protected retirement, retain checkpoint, stopped-provider, capacity-release, and
restored-file receipts. Before the first qualified hosted image rollout, verify actual physical loss in a disposable
session, restored acknowledged bytes, the original tool identity, a rejected stale request, and one active owner.
Reload an application-only edit and explicitly apply an environment-handler edit. Verify current served behavior,
file and command receipts, and the declared guest lifetime. Successful compilation alone does not establish applied code.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## The Worker, Console, CLI, and controlled database commands in a release share one declared source revision. {#release-revision}

Derived from this contract’s Rules and Local adaptations.
