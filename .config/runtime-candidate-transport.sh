#!/usr/bin/env bash
set -euo pipefail

operation=$1
descriptor=$2
run_id=$3
commit=$4
run_attempt=$5
shift 5

repo=mechane-ai/mechane
repo_id=1437633529
id_pattern='^[1-9][0-9]*$'
digest_pattern='^[0-9a-f]{64}$'

reject() {
  printf '%s\n' "$1" >&2
  exit 1
}

[[ "$run_id" =~ $id_pattern && "$run_attempt" =~ $id_pattern && "$commit" =~ ^[0-9a-f]{40}$ ]] ||
  reject 'Select an exact runtime candidate run, source and attempt.'

artifact_metadata() {
  local part=$1 artifact_id=$2 artifact_digest=$3
  gh api "repos/$repo/actions/artifacts/$artifact_id" |
    jq -e --argjson id "$artifact_id" --argjson run "$run_id" --argjson repo "$repo_id" \
      --arg name "mechane-unqualified-$part-$commit-attempt-$build_attempt" \
      --arg commit "$commit" --arg digest "sha256:$artifact_digest" '
        select(.id == $id and .name == $name and .expired == false and .digest == $digest)
        | select(.workflow_run | .id == $run and .repository_id == $repo and .head_repository_id == $repo
          and .head_sha == $commit)
      '
}

seal_part() {
  local part=$1 artifact_id=$2 artifact_digest=$3 archive_digest=$4
  [[ "$artifact_id" =~ $id_pattern && "$artifact_digest" =~ $digest_pattern &&
    "$archive_digest" =~ $digest_pattern ]] || reject "Select the build artifact ID and SHA-256 digests for $part."

  if ! artifact_metadata "$part" "$artifact_id" "$artifact_digest" |
    jq -e '(.expires_at | fromdateiso8601) >= (now + 73 * 3600)' > /dev/null; then
    reject "The same-run $part archive must remain available through promotion. Re-run the full workflow to refresh the build."
  fi
  jq -n --arg part "$part" --argjson id "$artifact_id" --arg digest "$artifact_digest" \
    --arg archive_digest "$archive_digest" '{key: $part, value: {id: $id, zip_sha256: $digest, tar_sha256: $archive_digest}}'
}

download_part() {
  local part=$1 artifact_id artifact_digest archive_digest
  local zip="$temporary/$part.zip" archive="$temporary/$part.tar"
  artifact_id=$(jq -er --arg part "$part" '.parts[$part].id | tostring | select(test("^[1-9][0-9]*$"))' "$descriptor")
  artifact_digest=$(jq -er --arg part "$part" '.parts[$part].zip_sha256 | select(test("^[0-9a-f]{64}$"))' "$descriptor")
  archive_digest=$(jq -er --arg part "$part" '.parts[$part].tar_sha256 | select(test("^[0-9a-f]{64}$"))' "$descriptor")
  artifact_metadata "$part" "$artifact_id" "$artifact_digest" > /dev/null ||
    reject "The same-run $part artifact differs from the sealed transport."
  gh api "repos/$repo/actions/artifacts/$artifact_id/zip" > "$zip"
  printf '%s  %s\n' "$artifact_digest" "$zip" | sha256sum -c /dev/stdin > /dev/null
  unzip -p "$zip" "mechane-candidate-$part.tar" > "$archive"
  unlink "$zip"
  printf '%s  %s\n' "$archive_digest" "$archive" | sha256sum -c /dev/stdin > /dev/null
}

if [[ "$operation" == seal ]]; then
  build_attempt=$1
  shift
  [[ "$build_attempt" =~ $id_pattern && "$build_attempt" -le "$run_attempt" && "$#" -eq 9 ]] ||
    reject 'Select the completed build attempt and all three retained parts.'
  (
    seal_part core "$1" "$2" "$3"
    seal_part guest "$4" "$5" "$6"
    seal_part cli-other "$7" "$8" "$9"
  ) | jq -s --argjson attempt "$build_attempt" '{format_version: 1, build_attempt: $attempt, parts: from_entries}' > "$descriptor"
  exit 0
fi

output=$1
build_attempt=$(jq -er 'select(.format_version == 1) | .build_attempt | tostring | select(test("^[1-9][0-9]*$"))' "$descriptor")
[[ "$build_attempt" -le "$run_attempt" ]] || reject 'The transport references a future build attempt.'
temporary=$(mktemp -d)
trap 'rm -rf -- "$temporary"' EXIT

case "$operation" in
  restore)
    parts=(core guest cli-other)
    downloads=()
    for part in "${parts[@]}"; do
      download_part "$part" &
      downloads+=("$!")
    done
    failed=false
    for download in "${downloads[@]}"; do
      if ! wait "$download"; then
        failed=true
      fi
    done
    if [[ "$failed" == true ]]; then
      reject 'Could not verify all sealed build archives.'
    fi
    for part in "${parts[@]}"; do
      tar -xf "$temporary/$part.tar" -C "$output" --keep-old-files \
        --exclude='./artifacts.json' --exclude='./installation.json' --exclude='./release.json'
      unlink "$temporary/$part.tar"
    done
    ;;
  guest)
    guest_name=${output##*/}
    [[ "$guest_name" =~ ^mechane-guest-v[0-9]+\.[0-9]+\.[0-9]+\.oci\.tar$ && ! -e "$output" ]] ||
      reject 'Select a new guest archive path for the target version.'
    download_part guest
    tar -xOf "$temporary/guest.tar" "$guest_name" > "$output"
    ;;
  *)
    reject 'Expected seal, restore or guest.'
    ;;
esac
