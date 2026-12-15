---
id: security-api-key-lifecycle
kind: boundary
owner: mechane
governs:
  - "packages/worker/server/src/auth/**"
  - "packages/worker/runtime/src/operations/**"
  - "packages/worker/authority-store/src/store/api/auth/**"
  - "packages/shared/protocol/src/operations/auth/**"
  - "packages/shared/protocol/src/operations/service-principals/**"
  - "packages/worker/server/src/managed/service-credentials.ts"
  - "packages/worker/authority-store/src/store/api/configuration/workspaces.ts"
---

# Security API key lifecycle

Store issued keys as hashes bound to owner, scope, and expiry, revoke them permanently, and fail with distinct unauthenticated errors.

### Rules

Generate keys from a cryptographically secure random source.
Store only a hash of each key, with its owner, granted scope, expiry, and revocation state.
Return the key secret once, in the issuance response, and never from metadata, listing, or inspection endpoints.
Bind a purpose-specific key to its purpose, such as uploading invoices for one account, and deny every other operation.
Bind a capability key to its named resource, and recheck its issuer's access and revocation on each use.
Default new and existing keys to no optional grants.

Issue keys only through a live interactive session or an independent proof; an existing key cannot mint, approve, or extend another key.
Persist the requested scope and lifetime with the pending request, display them before approval, and do not let approval change them.
Approve an elevated grant only from a live interactive session of a principal who holds that grant.
Expire unclaimed issuance requests, and deliver an approved key once, bound to the request that asked for it.
Use one issuance, resolution, metadata, revocation, and audit path for every key kind.
Record issuance, elevated grants, and revocation with identifiers only, never the secret.

Give every key an explicit expiry within a declared maximum lifetime, and show the actual expiry after issuance.
Changing issuance defaults never extends existing keys.
Revoke keys permanently; re-enabling an owner, service, or membership never revives them.
Revoke keys derived from an identity, membership, or binding when that source changes or is removed.
Recheck the owner's current eligibility on every authentication, and fail closed when the eligibility source is unavailable.

Reject expired, revoked, and invalid keys as unauthenticated, such as HTTP 401, with distinct error codes that state how to recover.
State the actual expiry in an expired-key error.
Over HTTP, send a `WWW-Authenticate` challenge with every 401, and include the bearer `invalid_token` error only when the request supplied a credential.
Report a failed upstream credential that the server holds with an error other than unauthenticated, so clients keep their valid key.

### Checks

Inspect key storage and confirm it holds no plaintext secret and that each record carries owner, scope, expiry, and revocation state.
Authenticate with expired, revoked, malformed, and absent keys, and compare status, error code, message, and challenge header.
Revoke a key, disable and re-enable its owner, and confirm the key stays invalid.
Attempt to issue or extend a key using only an existing key and confirm refusal.
Change an issuance default and confirm existing expiries are unchanged.
Search logs, audit records, and metadata responses for key secrets.

### Local adaptations

mechane issues its `mk_` keys through browser-approved device requests. The Postgres auth store keeps token hashes,
principal ownership, purpose, name, expiry, and revocation. A device request fixes its purpose and requested lifetime
before approval. The browser reviews those values before approving. Pending device requests allow 24 hours.
An API key cannot approve another key.

Shared workspace owners can use their browser session or browser-approved CLI login to provision a service key
for a stable workspace-local subject. Allocate a distinct member principal. Bind its key to creator-scoped Managed
Agents requests and reject it at private operator routes and OIDC-only deployments. Keep the principal stable on
rotation. Revoke the previous key atomically and invalidate every key when membership is removed. Return the new
secret once and expose only metadata on inspection. Named automation keys cannot provision service credentials.

Claim approved credentials once. Metadata and audits contain identifiers only. Keep browser sessions, device polling
tokens, sign-in state, and API keys in the same trusted auth store with separate purposes and expiries.

Resolve keys and current membership against Postgres on every request. There is no separate key-cache authority.
Revocation is permanent and effective on the next request. Token lifetime defaults and maximums are validated server
settings; changing them does not change an issued key's expiry. An upstream authentication failure never tells the
client to discard its otherwise valid mechane key.

Charge public sign-in/device traffic and failed credential resolution to the shared address allowance. Resolve a key
or browser session and its owner's eligibility before classifying it as authenticated work. Successful authenticated
API requests use the existing principal allowance, so ordinary work behind one address does not exhaust anonymous
authentication admission. A header alone never bypasses validation. Keep the configured ceilings and unauthenticated
challenge semantics unchanged; an exhausted address allowance may return its existing rate-limit response.

Exhaust an anonymous address through public requests. A valid bearer and browser session on that address must still
work within their principal allowance. Invalid and missing credentials and public device polling remain rate limited.
With address allowance available, invalid bearer authentication retains its 401 `invalid_token` challenge.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## An API key is generated from a cryptographically secure random source. {#key-entropy}

Derived from this contract’s Rules and Local adaptations.

## A stored application API key uses a digest for lookup and verification. {#digest-lookup}

Derived from this contract’s Rules and Local adaptations.
