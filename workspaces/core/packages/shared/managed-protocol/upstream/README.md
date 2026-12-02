# Managed Agents wire fixture

`anthropic-v2.10.0.openapi.json.gz` is the unmodified OpenAPI 3.1 mock specification from the official Python SDK,
distributed under the adjacent Apache 2.0 license. The generator and SDK probe verify its bytes against
[the pinned checksum](upstream.sha256). Only the schema projections ship in the Worker.
[Pinned upstream file](https://github.com/anthropics/anthropic-sdk-python/blob/v2.10.0/scripts/mock-spec.json.gz)

Update the SDK pins, compressed bytes and digest together. Review the upstream HTTP operations, webhook event names, and
request, response and event schemas against the
[hosted feature reference](../../../../docs/managed-agents-compatibility.md). Run the stock SDK probes against the local
server.

From `workspaces/core`, run `node packages/shared/managed-protocol/upstream/generate-requests.mjs` to regenerate
[the HTTP and webhook inventory](compatibility-matrix.json), runtime request schemas and sandbox tool inputs. Pass
`--check` to verify the three outputs and Worker handler coverage. An unknown upstream route family stops generation.
Classify its routes in [route coverage](route-coverage.mts) and review their user-visible behavior. Messages, Models and
named organization administration families belong to other Claude APIs. The inventory includes organization webhook and
tunnel endpoints because hosted agents can depend on them. It also records outbound webhook events separately from HTTP
operations. Update the feature reference for new capabilities and exclusions.

The request projection includes documented self-hosted MCP identity fields and nullable session override lists.
[Agent identity](https://platform.claude.com/docs/en/managed-agents/self-hosted/agent-identity) ·
[Session overrides](https://platform.claude.com/docs/en/managed-agents/sessions)

The self-hosted server retains URL images, URL documents, and file-ID images in the public session history and omits
them from model input. Send base64 data to show the model an image or PDF, or send document text inline. A file-ID
document requires the hosted Files API. The managed session replay scenario checks the original public event and the
outgoing provider request separately.
[Self-hosted content differences](https://platform.claude.com/docs/en/managed-agents/self-hosted/differences)
