#!/usr/bin/env bash
set -euo pipefail

tenet check --all --mechanical --base "${TENET_BASE:?Set TENET_BASE to the comparison commit}" \
  --clause 'universal@1#file-ceiling,universal@1#function-ceiling' --json |
  jq -e '
    if .schema == "tenet.error/1" then .
    elif any(.obligations[]; .clause == "universal@1#file-ceiling")
         and any(.obligations[]; .clause == "universal@1#function-ceiling")
    then {run, base, complete, coverage, native, findings, causes,
          debt: ([.advisories[] | select(.kind == "ratchet_debt")] | length)}
    else error("Missing file or function ceiling coverage")
    end
  '
