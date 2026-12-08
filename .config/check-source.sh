#!/usr/bin/env bash
set -euo pipefail

base=''
scope=full
check_provider=true
check_tofu=true
elements_manifest=workspaces/core/packages/browser/elements/package.json
head=$(git rev-parse HEAD)

case "${GITHUB_EVENT_NAME:-}" in
  pull_request)
    first_parent=$(git rev-parse --verify HEAD^1 2>/dev/null || true)
    if [[ -n "$first_parent" && "$first_parent" == "${EVENT_BASE:-}" ]]; then
      base=$first_parent
    fi
    ;;
  push)
    if [[ ${EVENT_BASE:-} =~ ^[0-9a-f]{40}$ ]] && git merge-base --is-ancestor "$EVENT_BASE" "$head" 2>/dev/null; then
      base=$EVENT_BASE
    fi
    ;;
esac

# Only main's first-parent history can supply a successful baseline for the whole diff.
checked_base() {
  local runs ancestors ancestor
  runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/check.yml/runs?branch=main&event=push&status=success&per_page=32" |
    jq -er --arg repo "$GITHUB_REPOSITORY_ID" '.workflow_runs[]
      | select(.path == ".github/workflows/check.yml" and .event == "push" and .head_branch == "main"
        and .status == "completed" and .conclusion == "success"
        and (.repository.id | tostring) == $repo and (.head_repository.id | tostring) == $repo)
      | .head_sha') || return 1
  ancestors=$(git rev-list --first-parent --max-count=16 "$1") || return 1
  for ancestor in $ancestors; do
    if grep -Fxq "$ancestor" <<< "$runs"; then
      printf '%s\n' "$ancestor"
      return 0
    fi
  done
  return 1
}

# Ambient declarations may affect files outside the import graph.
has_local_types() {
  local path=$1 previous='' current=''
  local declaration='(^|[^[:alnum:]_$])declare([^[:alnum:]_$]|$)'
  if git cat-file -e "$base:$path" 2>/dev/null; then
    previous=$(git show "$base:$path") || return 1
  fi
  if [[ -f "$path" ]]; then
    current=$(cat "$path") || return 1
  fi
  [[ ! "$previous" =~ $declaration && ! "$current" =~ $declaration ]]
}

# Compare the whole manifest except for the Elements release version and non-dependency entry metadata.
only_elements_metadata_changed() {
  local previous current
  local without_metadata='select(.version | strings | test("^[0-9]+[.][0-9]+[.][0-9]+$")) | del(.version, .exports, .bin)'
  previous=$(git show "$base:$elements_manifest" | jq -ce "$without_metadata") || return 1
  current=$(jq -ce "$without_metadata" "$elements_manifest") || return 1
  [[ "$previous" == "$current" ]]
}

if [[ -n "$base" && "$base" != "$head" ]] && verified=$(checked_base "$base"); then
  base=$verified
  changed=$(mktemp)
  trap 'rm -f "$changed"' EXIT
  if git diff --no-renames --name-only -z "$base" "$head" -- >"$changed" && [[ -s "$changed" ]]; then
    check_provider=false
    check_tofu=false
    selected='diff'
    guidance=false
    other=false
    while IFS= read -r -d '' path; do
      case "$path" in
        workspaces/core/infrastructure/provider/*)
          check_provider=true
          ;;
        workspaces/core/infrastructure/modules/*|workspaces/core/infrastructure/examples/*|.config/installations/*/*.tf)
          check_tofu=true
          ;;
        workspaces/core/infrastructure/*|mise.lock|mise.toml)
          check_provider=true
          check_tofu=true
          ;;
      esac
      if [[ "$selected" == full ]]; then
        continue
      fi
      # The public export omits the private guidance workspaces, checker, and mise task.
      if [[ -f .config/check-guidance.mts ]] && [[ "$path" == workspaces/strategy/*.md || "$path" == workspaces/conventions/*.md || "$path" == .context/index.md ]]; then
        guidance=true
      else
        other=true
      fi
      if [[ "$guidance" == true && "$other" == true ]]; then
        selected=full
        continue
      fi
      if [[ ! "$path" =~ ^[a-zA-Z0-9_./@+-]+$ || -L "$path" ]]; then
        selected=full
        continue
      fi
      if [[ ! -f "$path" ]]; then
        if [[ -e "$path" || "$path" != workspaces/core/packages/browser/* ]] || ! git cat-file -e "$base:$path" 2>/dev/null; then
          selected=full
          continue
        fi
      fi
      if [[ "$guidance" == true ]]; then
        selected=guidance
        continue
      fi
      case "$path" in
        .context/*.md|.config/installations/*/README.md|workspaces/core/docs/*.md|workspaces/core/packages/browser/elements/*.md)
          ;;
        workspaces/core/infrastructure/provider/*.go|workspaces/core/infrastructure/modules/*.tf|workspaces/core/infrastructure/examples/*.tf|.config/installations/*/*.tf)
          ;;
        .config/deploy-hosted.sh)
          case "$selected" in
            diff|shell) selected=shell ;;
            *) selected=full ;;
          esac
          ;;
        "$elements_manifest")
          if [[ ! -f "$path" ]] || ! only_elements_metadata_changed; then
            selected=full
          elif [[ "$selected" == diff ]]; then
            selected=browser
          elif [[ "$selected" == shell ]]; then
            selected=full
          fi
          ;;
        workspaces/core/packages/browser/elements/bin/*.mjs|workspaces/core/packages/browser/elements/bin/*.d.mts|workspaces/core/packages/browser/elements/templates/*)
          if [[ "$selected" == shell ]]; then
            selected=full
          elif [[ "$selected" == diff ]]; then
            selected=browser
          fi
          ;;
        workspaces/core/packages/browser/elements/scripts/*.mts)
          if [[ "$selected" == shell ]] || ! has_local_types "$path"; then
            selected=full
          elif [[ "$selected" == diff ]]; then
            selected=browser
          fi
          ;;
        workspaces/core/packages/browser/elements/packages/*/src/*.ts|workspaces/core/packages/browser/elements/packages/*/src/*.tsx|workspaces/core/packages/browser/elements/packages/*/src/*.css|workspaces/core/packages/browser/elements/recipes/*.tsx|workspaces/core/packages/*/*/src/*.ts|workspaces/core/packages/*/*/src/*.tsx|workspaces/core/packages/browser/*/src/*.css)
          if [[ "$selected" == shell || "$path" == *.d.ts || ! "$path" =~ ^(workspaces/core/packages/(browser|node|shared|worker)/[^/]+)/ ]]; then
            selected=full
          elif [[ ! -f "${BASH_REMATCH[1]}/package.json" ]]; then
            selected=full
          elif [[ "$path" =~ ^workspaces/core/packages/node/(boundaries|checks|checks-kernel|distribution|locks|modules|normalizers|owned-rules|program|rule-generator|rule-shapes|rules)/ || "$path" == workspaces/core/packages/shared/releases/* ]]; then
            selected=full
          elif [[ "$path" != *.css ]] && ! has_local_types "$path"; then
            selected=full
          elif [[ "$path" != workspaces/core/packages/browser/* ]]; then
            selected=product
          elif [[ "$selected" == diff ]]; then
            selected=browser
          fi
          ;;
        *)
          selected=full
          ;;
      esac
    done <"$changed"
    if [[ "$selected" != full ]]; then
      git diff --check "$base" "$head" --
      scope=$selected
    fi
  fi
fi

infrastructure_tools=''
if [[ "$check_provider" == true ]]; then
  infrastructure_tools=go
fi
if [[ "$check_tofu" == true ]]; then
  infrastructure_tools="${infrastructure_tools:+$infrastructure_tools }opentofu"
fi

printf 'Source check scope: %s (provider: %s, OpenTofu: %s)\n' "$scope" "$check_provider" "$check_tofu"
printf 'scope=%s\nbase=%s\nprovider=%s\ntofu=%s\ninfrastructure_tools=%s\n' \
  "$scope" "$base" "$check_provider" "$check_tofu" "$infrastructure_tools" >>"$GITHUB_OUTPUT"
