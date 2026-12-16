#!/usr/bin/env bash
set -euo pipefail

base=$(git merge-base HEAD "${TENET_BASE:?Set TENET_BASE to the comparison commit}")
scratch=$(mktemp -d "${TMPDIR:-/tmp}/mechane-ceilings.XXXXXXXX")
cleanup() {
  if [[ -f "$scratch/history/.git" ]]; then
    git worktree remove --force "$scratch/history"
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

# The sync preview measures production sizes without starting model review or native checks.
tenet sync --dry-run --json >"$scratch/head.json"
seed=$(jq -er '
  .active_ratchet
  | select(.active and .root == "workspaces/core" and .gaps == [] and .covered == .count
      and (.subjects | length) == .count and .authority == "code-module-file-roles#concept-cohesion"
      and (.rules | sort) == ["universal@1#file-ceiling", "universal@1#function-ceiling"])
  | .seed // error("Missing ceiling seed")
' "$scratch/head.json") || { echo "Incomplete ceiling approval or coverage. Run tenet sync --dry-run." >&2; exit 1; }
git merge-base --is-ancestor "$seed" "$base" || { echo "Missing ceiling seed $seed in $base history" >&2; exit 1; }

git worktree add --quiet --detach "$scratch/history" "$seed"
(cd "$scratch/history" && tenet sync --dry-run --json) >"$scratch/seed.json"
git -C "$scratch/history" checkout --quiet --detach "$base"
(cd "$scratch/history" && tenet sync --dry-run --json) >"$scratch/base.json"

# Historical approvals may predate the current digest. Only the working tree grants debt.
jq -es --arg base "$base" '
  def sizes:
    (.active_ratchet // .adoption)
    | if (.gaps | all(startswith("Explicit owner rebind required for "))) and (.subjects | length) == .count
      then INDEX(.subjects[]; .subject)
      else error("Incomplete size history: \(.gaps)") end;
  (.[0] | sizes) as $seed | (.[1] | sizes) as $prior | .[2].active_ratchet
  | [.subjects[] | .subject as $id
     | ([($seed[$id].actual // .nominal), ($prior[$id].actual // .nominal)] | min) as $limit
     | select(.actual > $limit) | {subject, actual, allowed: $limit}] as $violations
  | if $violations == [] then {seed, base: $base, debt: .count}
    else error("Production size violations: \($violations)") end
' "$scratch/seed.json" "$scratch/base.json" "$scratch/head.json"
