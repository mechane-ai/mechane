---
id: evidence-export
kind: boundary
owner: mechane
governs:
  - "packages/shared/sandbox-wire/src/evidence-export.ts"
  - "packages/node/guest/src/evidence/**"
  - "packages/worker/runtime/src/operations/evidence.ts"
  - "packages/worker/sandbox/src/evidence/export-evidence.ts"
  - "packages/worker/sandbox/src/sandbox-object.ts"
  - "packages/worker/sandbox/src/service/evidence-route.ts"
  - "packages/worker/sandbox/src/service/serve-evidence-content.ts"
---

# Evidence export

Copy only this mech's verified durable evidence into its current home without recapture or provider authority.

### Rules

The authenticated operator may inspect a retained capture through its workspace and mech. Scope every metadata and media
read to that pair. Read from stored receipts and media without starting a model or guest. For a copy, accept only the artifact ID
from the caller and use the private service's bound sandbox owner and current machine admission. An agent-facing tool
must derive that scope from its admitted session. Resolve the owner's ready capture before allocating compute or reading
bytes. Foreign, absent, pending and failed captures cannot become ready exports.

Copy the durable original through the private sandbox transport, without public URLs, object keys, or member credentials.
Keep provider upload APIs, credential issuance, and scope policy outside mechane. Generic credential custody belongs
to the workspace vault. Validate the guest's bounded bytes against the saved digest
and byte count before atomically replacing a fixed artifact file under its home. Never accept a caller-selected path.
Use the command gate so copying cannot race a frozen home checkpoint. Clean up temporary files after each attempt.

Return the exact copied path, digest, media type, byte count, and current machine identity. A response lost after copying
may safely repeat the same immutable copy; it must never recapture a browser page. A replacement machine can copy the
same durable original. Ready means the current machine's file was verified, not that a new home checkpoint committed.
Normal home persistence and its failures remain explicit. Failed or interrupted copies never report Ready. A known
guest integrity or input refusal is Failed, not an automatic polling loop over the same rejected bytes.

### Checks

Check a saved artifact through the operator metadata and media routes in `packages/worker/runtime/src/operations/evidence.ts`.
Verify that the media matches its receipt and a different owner cannot read it. Exercise the authenticated export in
`packages/worker/sandbox/src/service/evidence-route.ts` and verify the copied bytes through ordinary shell access.
Compare the digest after replacing the environment and repeating that export. Try a
foreign artifact and changed transfer bytes; neither may produce a ready file. Lose the copy response and repeat the
request to verify one stable file without a new capture. Keep the provider-copy qualification with its owning CLI.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Evidence inspection authorizes the requested capture against the operator's workspace and mech. {#capture-authorization}

Derived from this contract’s Rules and Local adaptations.
