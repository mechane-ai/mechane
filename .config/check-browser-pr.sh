#!/usr/bin/env bash
set -euo pipefail

base=${1:?Expected the checked merge parent}
root=$(git rev-parse --show-toplevel)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

git -C "$root" diff --no-renames --name-only --diff-filter=d -z "$base" HEAD -- >"$scratch/changed"
format_files=()
syntax_files=()
while IFS= read -r -d '' path; do
  case "$path" in
    workspaces/core/packages/browser/*.ts|workspaces/core/packages/browser/*.tsx|workspaces/core/packages/browser/*.mts|workspaces/core/packages/browser/*.mjs)
      syntax_files+=("$path")
      format_files+=("${path#workspaces/core/}")
      ;;
    workspaces/core/packages/browser/*.css|workspaces/core/packages/browser/*.json|workspaces/core/packages/browser/*.md|workspaces/core/packages/browser/*.html|workspaces/core/docs/*.md|workspaces/core/tsconfig.browser.json)
      format_files+=("${path#workspaces/core/}")
      ;;
  esac
done <"$scratch/changed"
if [[ ${#format_files[@]} == 0 ]]; then
  exit 0
fi

cd "$root/workspaces/core"
bun install --filter @mechane/core --frozen-lockfile --ignore-scripts
status=0
node_modules/.bin/oxfmt --check --disable-nested-config -c .oxfmtrc.json "${format_files[@]}" || status=1
if [[ ${#syntax_files[@]} != 0 ]]; then
  printf '{}\n' >"$scratch/syntax.json"
  cd "$root"
  workspaces/core/node_modules/.bin/oxlint -c "$scratch/syntax.json" -A all \
    -D no-dupe-args -D no-dupe-keys -D no-duplicate-case -D no-unreachable \
    --disable-nested-config --no-ignore --format github "${syntax_files[@]}" || status=1
fi
exit "$status"
