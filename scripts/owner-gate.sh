#!/usr/bin/env bash
# owner-gate: has the repository owner approved this high-risk PR? (#1705)
#
# A PR that touches the paths that decide what passes (hooks, settings, CI,
# ci-check, docker, dependency manifests, DB migrations) needs the owner's
# `owner-approved` label. The session that wrote the PR must not be the one that
# decides it is safe to merge, and GitHub does not count an author's own
# approval, so a label the owner adds is the human signal on a solo repository.
# A new push removes the label in CI (see .github/workflows/ci.yml), so the
# approval always refers to the code that is there now.
#
# Usage: owner-gate.sh <issue-events.json> <owner-login>
#   issue-events.json: the array from GET /repos/{o}/{r}/issues/{n}/events (all pages merged)
# exit 0 = approved; 1 = not approved (reason on stderr); 2 = bad usage
set -uo pipefail

LABEL="${OWNER_GATE_LABEL:-owner-approved}"

if [ $# -ne 2 ] || [ ! -r "$1" ]; then
  echo "usage: owner-gate.sh <issue-events.json> <owner-login>" >&2
  exit 2
fi
events="$1" owner="$2"

# The latest labeled/unlabeled event for the gate label decides.
last="$(jq -c --arg l "$LABEL" '
  [ .[] | select((.event == "labeled" or .event == "unlabeled") and .label.name == $l) ]
  | sort_by(.created_at) | last // empty' "$events" 2>/dev/null)" || {
  echo "owner-gate: could not parse $events" >&2
  exit 1
}

if [ -z "$last" ]; then
  echo "owner-gate: no '$LABEL' label. This PR touches high-risk paths; $owner must review it and add the label." >&2
  exit 1
fi

kind="$(jq -r '.event' <<<"$last")"
actor="$(jq -r '.actor.login // ""' <<<"$last")"

if [ "$kind" != "labeled" ]; then
  echo "owner-gate: '$LABEL' was removed (by $actor). $owner must add it again after reviewing the current head." >&2
  exit 1
fi
if [ "$actor" != "$owner" ]; then
  echo "owner-gate: '$LABEL' was added by $actor, not $owner." >&2
  exit 1
fi
echo "owner-gate: approved by $owner"
exit 0
