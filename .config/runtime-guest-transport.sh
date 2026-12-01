#!/usr/bin/env bash
set -euo pipefail

descriptor=$1
run_id=$2
commit=$3
run_attempt=$4
output=$5
repo=mechane-ai/mechane
repo_id=1437633529

[[ "$run_id" =~ ^[1-9][0-9]*$ && "$run_attempt" =~ ^[1-9][0-9]*$ && "$commit" =~ ^[0-9a-f]{40}$ ]]
[[ ! -e "$output" ]]
artifact_id=$(jq -er '.guest_artifact_id | tostring | select(test("^[1-9][0-9]*$"))' "$descriptor")
build_attempt=$(jq -er '.build_attempt | tostring | select(test("^[1-9][0-9]*$"))' "$descriptor")
archive_digest=$(jq -er '.guest_archive_sha256 | select(test("^[0-9a-f]{64}$"))' "$descriptor")
[[ "$build_attempt" -le "$run_attempt" ]]
artifact_path="repos/$repo/actions/artifacts/$artifact_id"
artifact_name="mechane-unqualified-guest-$commit-attempt-$build_attempt"
artifact=$(gh api "$artifact_path")
artifact_digest=$(jq -er --argjson id "$artifact_id" --argjson run "$run_id" --argjson repo "$repo_id" \
  --arg commit "$commit" --arg name "$artifact_name" '
    select(.id == $id and .expired == false and .name == $name)
    | select(.workflow_run | .id == $run and .repository_id == $repo and .head_repository_id == $repo
      and .head_sha == $commit)
    | .digest | select(test("^sha256:[0-9a-f]{64}$")) | ltrimstr("sha256:")
  ' <<< "$artifact")

temporary=$(mktemp -d)
trap 'rm -rf -- "$temporary"' EXIT
zip="$temporary/guest.zip"
archive="$temporary/mechane-candidate-guest.tar"
gh api "$artifact_path/zip" > "$zip"
printf '%s  %s\n' "$artifact_digest" "$zip" | sha256sum -c /dev/stdin > /dev/null
unzip -p "$zip" mechane-candidate-guest.tar > "$archive"
printf '%s  %s\n' "$archive_digest" "$archive" | sha256sum -c /dev/stdin > /dev/null
guest_name=${output##*/}
tar -xOf "$archive" "$guest_name" > "$output"
