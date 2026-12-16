#!/usr/bin/env bash
set -euo pipefail

base=''
scope=full
deepen=true
check_provider=true
check_tofu=true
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

# The infrastructure commands live in the product workspace. Compare their
# root tool declarations and locked downloads together against the checked base.
infrastructure_tool_changes() {
  [[ -f mise.toml && ! -L mise.toml && -f mise.lock && ! -L mise.lock ]] || return 1
  if [[ "$compare_core" == true ]]; then
    [[ -f workspaces/core/mise.toml && ! -L workspaces/core/mise.toml ]] || return 1
  fi
  # Optional Ubuntu stdlib parser. Missing support or unreadable inputs select both checks.
  python3 -I -S - "$base" "$head" "$compare_core" 2>/dev/null <<'PYTHON'
import json
import re
import subprocess
import sys
import tomllib

def read(commit, path):
    source = subprocess.check_output(["git", "cat-file", "blob", f"{commit}:{path}"])
    return tomllib.loads(source.decode())

def inputs(commit):
    config = read(commit, "mise.toml")
    lock = read(commit, "mise.lock")
    # Templates can run commands or interpolate values during config loading.
    encoded = json.dumps([config, lock])
    if any(marker in encoded for marker in ("{{", "{%", "{#")):
        sys.exit(1)
    tasks = config.pop("tasks")
    for name, task in tasks.items():
        if name.startswith("infrastructure:") or not isinstance(task, dict):
            sys.exit(1)
        if task.keys() - {"description", "depends", "run"}:
            sys.exit(1)
    # Ignore only ordinary version bumps with a matching lock entry. Keep
    # custom install options, tool additions/removals and all shared settings.
    infrastructure = {}
    for name, pin in config["tools"].items():
        if not isinstance(pin, str) or not re.fullmatch(r"\d+\.\d+\.\d+", pin):
            continue
        entry, = lock["tools"][name]
        if entry["version"] != pin:
            sys.exit(1)
        if name in ("go", "opentofu"):
            infrastructure[name] = entry
        config["tools"][name] = None
        lock["tools"][name] = None
    if infrastructure.keys() != {"go", "opentofu"}:
        sys.exit(1)
    return json.dumps([config, lock], sort_keys=True), infrastructure

# Only plain static task bodies can change independently of the two
# infrastructure entry points. Keep setup, task aliases, environment,
# template evaluation and the infrastructure commands in the comparison.
def core_inputs(commit):
    core = read(commit, "workspaces/core/mise.toml")
    tasks = core["tasks"]
    for name, task in list(tasks.items()):
        if not re.fullmatch(r"(?:checks?|lint|smoke)(?::[a-z0-9-]+)*", name):
            continue
        if task.keys() - {"description", "depends", "wait_for", "run"}:
            continue
        if not any(marker in json.dumps(task) for marker in ("{{", "{%", "{#")):
            del tasks[name]
    return json.dumps(core, sort_keys=True)

if sys.argv[3] == "true" and core_inputs(sys.argv[1]) != core_inputs(sys.argv[2]):
    sys.exit(1)
old_shared, old = inputs(sys.argv[1])
new_shared, new = inputs(sys.argv[2])
if old_shared != new_shared:
    sys.exit(1)
print(" ".join(name for name in old if old[name] != new[name]) or "none")
PYTHON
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

if [[ -n "$base" && "$base" != "$head" ]] && verified=$(checked_base "$base"); then
  base=$verified
  changed=$(mktemp)
  trap 'rm -f "$changed"' EXIT
  if git diff --no-renames --name-only -z "$base" "$head" -- >"$changed" && [[ -s "$changed" ]]; then
    deepen=false
    check_provider=false
    check_tofu=false
    compare_tools=false
    compare_core=false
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
        mise.toml|mise.lock|workspaces/core/mise.toml)
          compare_tools=true
          if [[ "$path" == workspaces/core/mise.toml ]]; then compare_core=true; fi
          ;;
        # The Node action executes its .mts directly. This config is only for tsc.
        .github/actions/bootstrap-mise/tsconfig.json) ;;
        workspaces/core/infrastructure/*|.config/bootstrap.sh|.config/mise-release.sh|\
          .github/actions/setup/*|.github/actions/bootstrap-mise/*)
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
      elif [[ "$path" != .context/*.md ]]; then
        # Context prose needs only the diff checks already included in guidance.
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
        .context/*.md|.config/installations/*/README.md|workspaces/core/docs/*.md)
          ;;
        workspaces/core/infrastructure/provider/*.go|workspaces/core/infrastructure/modules/*.tf|workspaces/core/infrastructure/examples/*.tf|.config/installations/*/*.tf)
          ;;
        .config/deploy-hosted.sh)
          case "$selected" in
            diff|shell) selected=shell ;;
            *) selected=full ;;
          esac
          ;;
        workspaces/core/packages/browser/*/package.json)
          selected=full
          ;;
        workspaces/core/tsconfig.browser.json|workspaces/core/packages/browser/*)
          if [[ "$selected" == shell ]]; then
            selected=full
          elif [[ "$selected" == diff ]]; then
            selected=browser
          fi
          ;;
        workspaces/core/packages/*/*/src/*.ts|workspaces/core/packages/*/*/src/*.tsx|workspaces/core/packages/*/*/testing/*.ts)
          if [[ "$selected" == shell || "$path" == *.d.ts || ! "$path" =~ ^(workspaces/core/packages/(node|shared|worker)/[^/]+)/ ]]; then
            selected=full
          elif [[ ! -f "${BASH_REMATCH[1]}/package.json" ]]; then
            selected=full
          elif [[ "$path" =~ ^workspaces/core/packages/node/(boundaries|checks|checks-kernel|distribution|locks|modules|normalizers|owned-rules|program|rule-generator|rule-shapes|rules)/ || "$path" == workspaces/core/packages/shared/releases/* ]]; then
            selected=full
          # Only the direct native test globs executed by check:source share its scope.
          elif [[ ! "$path" =~ ^workspaces/core/packages/[^/]+/[^/]+/src/ &&
            ! "$path" =~ ^workspaces/core/packages/(node/cli|worker/(managed-store|server|runtime|sandbox|sandbox-egress))/testing/[^/.][^/]*\.ts$ ]]; then
            selected=full
          elif ! has_local_types "$path"; then
            selected=full
          else
            selected=product
          fi
          ;;
        *)
          selected=full
          ;;
      esac
    done <"$changed"
    if [[ "$compare_tools" == true ]]; then
      case "$(infrastructure_tool_changes || echo both)" in
        none) ;;
        go) check_provider=true ;;
        opentofu) check_tofu=true ;;
        *) check_provider=true; check_tofu=true ;;
      esac
    fi
    if [[ "$selected" != full ]]; then
      git diff --check "$base" "$head" --
      scope=$selected
    fi
  fi
fi

# Bind the completed PR job to its tested merge, even after GitHub deletes the PR ref.
pr_checked_tree() {
  local pr number pr_head run merge tree
  [[ "$(git rev-list --parents -1 HEAD)" == "$head $EVENT_BASE" ]] || return 1
  tree=$(git rev-parse 'HEAD^{tree}') || return 1
  pr=$(gh api "repos/$GITHUB_REPOSITORY/commits/$head/pulls" |
    jq -er --arg repo "$GITHUB_REPOSITORY_ID" --arg base "$EVENT_BASE" --arg head "$head" '
      [.[] | select(.merged_at and .merge_commit_sha == $head and .base.ref == "main" and .base.sha == $base
        and (.base.repo.id | tostring) == $repo and (.head.repo.id | tostring) == $repo)]
      | select(length == 1) | .[0] | [.number, .head.sha] | @tsv') || return 1
  read -r number pr_head <<< "$pr"
  [[ "$number" =~ ^[0-9]+$ && "$pr_head" =~ ^[0-9a-f]{40}$ ]] || return 1
  run=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/check.yml/runs?event=pull_request&head_sha=$pr_head&per_page=16" |
    jq -er --arg repo "$GITHUB_REPOSITORY_ID" --arg sha "$pr_head" '
      .workflow_runs | max_by(.id) | select(.path == ".github/workflows/check.yml" and .event == "pull_request"
        and .head_sha == $sha and .status == "completed" and .conclusion == "success" and .run_attempt == 1
        and (.repository.id | tostring) == $repo and (.head_repository.id | tostring) == $repo) | .id | numbers') || return 1
  [[ "$run" =~ ^[0-9]+$ ]] || return 1
  merge=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/jobs" |
    jq -er --argjson run "$run" --arg head "$pr_head" --arg pr "$number" '
      def passed: .status == "completed" and .conclusion == "success";
      [.jobs[] | select(.name == "check" and .run_id == $run and .run_attempt == 1 and .head_sha == $head and passed)
        | .steps[] | select(passed) | .name | capture("^Plan refs/pull/" + $pr + "/merge at (?<sha>[a-f0-9]{40})$").sha]
      | select(length == 1) | .[0]') || return 1
  [[ "$merge" =~ ^[0-9a-f]{40}$ ]] || return 1
  gh api "repos/$GITHUB_REPOSITORY/git/commits/$merge" |
    jq -e --arg sha "$merge" --arg tree "$tree" --arg base "$EVENT_BASE" --arg head "$pr_head" '
      .sha == $sha and .tree.sha == $tree and [.parents[].sha] == [$base, $head]' >/dev/null
}

if [[ "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/main && "$scope" != browser ]] &&
  [[ "$deepen" == false && "$base" == "$EVENT_BASE" ]] && pr_checked_tree; then
  scope=verified
  check_provider=false
  check_tofu=false
fi

# Diff, shell and guidance accept only a closed set of paths outside the production
# size policy. Unknown files, policy, checker or tool changes all select full.
ceilings=false
packages=false
if [[ "$scope" =~ ^(browser|product|full)$ ]]; then
  if [[ ${GITHUB_EVENT_NAME:-} == pull_request ]]; then
    # Pull requests join package setup with the ratchet after the tool bootstrap.
    ceilings=true
  else
    packages=true
  fi
fi
if [[ "$ceilings" == true ]]; then
  # Tenet needs the seed in the comparison history. A missing or ambiguous
  # declaration still goes to Tenet after the complete checkout.
  seed=$(git show "$head:.contracts/decisions.yaml" 2>/dev/null | sed -nE 's/^  seed: ([0-9a-f]{40})$/\1/p' || true)
  if [[ ! "$seed" =~ ^[0-9a-f]{40}$ ]] || ! git merge-base --is-ancestor "$seed" "$base" 2>/dev/null; then
    deepen=true
  fi
fi

# Plan one pinned bootstrap for the whole job, including mixed source and infrastructure edits.
tools=()
case "$scope" in
  full)
    tools=(node bun github:macromackie/ev-grep aqua:koalaman/shellcheck aqua:rhysd/actionlint)
    ;;
  product|browser) tools=(node bun) ;;
  guidance) tools=(node) ;;
  shell) tools=(aqua:koalaman/shellcheck) ;;
  diff|verified) ;;
  *) echo "Invalid source check scope" >&2; exit 1 ;;
esac
if [[ "$scope" == full || "$ceilings" == true ]]; then
  tools+=(github:macromackie/tenet)
fi
if [[ $check_provider == true ]]; then tools+=(go); fi
if [[ $check_tofu == true ]]; then tools+=(opentofu); fi

printf 'Source check scope: %s (provider: %s, OpenTofu: %s, sizes: %s, deepen: %s)\n' \
  "$scope" "$check_provider" "$check_tofu" "$ceilings" "$deepen"
printf 'ceilings=%s\ndeepen=%s\n' "$ceilings" "$deepen" >>"$GITHUB_OUTPUT"
printf 'scope=%s\nbase=%s\nprovider=%s\ntofu=%s\ntools=%s\npackages=%s\n' \
  "$scope" "$base" "$check_provider" "$check_tofu" "${tools[*]}" "$packages" >>"$GITHUB_OUTPUT"
