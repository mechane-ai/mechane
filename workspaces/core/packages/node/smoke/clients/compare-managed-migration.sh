#!/bin/sh
set -eu

# Check both targets before starting either run. Each uses an operator-selected test workspace.
: "${HOSTED_API_KEY:?Set the Anthropic test workspace key}"
: "${HOSTED_ENVIRONMENT_ID:?Set its environment ID}"
: "${HOSTED_MODEL:?Set its model ID}"
: "${MECHANE_ORIGIN:?Set the Mechane installation origin}"
: "${MECHANE_API_KEY:?Set the Mechane test workspace key}"
: "${MECHANE_ENVIRONMENT_ID:?Set its environment ID}"
: "${MECHANE_MODEL:?Set its model ID}"

# A comparison must exercise two different services, even when their workspace credentials differ.
node --input-type=module <<'JS'
let destination;
try {
  destination = new URL(process.env.MECHANE_ORIGIN);
} catch {
  throw new Error('Set MECHANE_ORIGIN to a valid installation origin');
}
if (destination.hostname === 'api.anthropic.com') {
  throw new Error('Set MECHANE_ORIGIN to the Mechane service being compared');
}
JS

example=packages/node/smoke/clients/managed-migration.mjs
unset ANTHROPIC_AUTH_TOKEN ANTHROPIC_WORKSPACE_ID

run_example() (
  export ANTHROPIC_BASE_URL="$1" ANTHROPIC_API_KEY="$2" MIGRATION_ENVIRONMENT_ID="$3" MIGRATION_MODEL="$4"
  if [ -n "$5" ]; then export ANTHROPIC_WORKSPACE_ID="$5"; fi
  unset HOSTED_API_KEY MECHANE_API_KEY
  node "$example" --allow-remote
)

echo 'Running the migration example against Anthropic' >&2
hosted=$(run_example https://api.anthropic.com "$HOSTED_API_KEY" "$HOSTED_ENVIRONMENT_ID" "$HOSTED_MODEL" "${HOSTED_WORKSPACE_ID:-}")
echo 'Running the same example against Mechane' >&2
mechane=$(run_example "$MECHANE_ORIGIN" "$MECHANE_API_KEY" "$MECHANE_ENVIRONMENT_ID" "$MECHANE_MODEL" "${MECHANE_WORKSPACE_ID:-}")
if [ -z "$hosted" ] || [ "$hosted" != "$mechane" ]; then
  printf 'Migration observations differ.\nAnthropic: %s\nMechane: %s\n' "$hosted" "$mechane" >&2
  exit 1
fi
printf 'Both providers passed: %s\n' "$mechane"
