#!/usr/bin/env bash
# Deploy Edge Functions one at a time, each followed by a smoke check (scripts/deploy/smoke.mjs).
# Run by .github/workflows/deploy-functions.yml after Yarin approves the production environment; can be run by hand
# from a clean checkout of main with the same variables.
#
#   FUNCTIONS="market-data ingest"   the functions to deploy, in order
#   SUPABASE_PROJECT_REF             the project
#   SUPABASE_ACCESS_TOKEN            read by the supabase CLI (never printed here)
#   ROLLBACK_TO                      optional: the commit of the last full deploy (scripts/deploy/plan.mjs), whose
#                                    functions were all live. When a smoke check fails, the function is deployed again
#                                    from it and checked; without it there is no automatic rollback and the run says
#                                    how to do it by hand.
#
# Stops at the first failure: later functions are not deployed. Migrations are never run here.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
SUPABASE="${SUPABASE_BIN:-supabase}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
: "${SUPABASE_PROJECT_REF:?set SUPABASE_PROJECT_REF}"
read -r -a LIST <<<"${FUNCTIONS//,/ }"
[[ ${#LIST[@]} -gt 0 ]] || { echo "Nothing to deploy."; exit 0; }

for fn in "${LIST[@]}"; do
  [[ "$fn" =~ ^[a-z0-9][a-z0-9-]*$ && -f "$ROOT/supabase/functions/$fn/index.ts" ]] || { echo "Unknown function: $fn" >&2; exit 2; }
done

deploy() { # $1 function, $2 checkout to deploy from
  (cd "$2" && "$SUPABASE" functions deploy "$1" --project-ref "$SUPABASE_PROJECT_REF" --use-api --yes)
}

smoke() { node "$ROOT/scripts/deploy/smoke.mjs" "$1"; }

note() { echo "$1"; echo "$1" >>"$SUMMARY"; }

note "### Deploy $(git -C "$ROOT" rev-parse --short HEAD)"
for fn in "${LIST[@]}"; do
  echo "::group::deploy $fn"
  if ! deploy "$fn" "$ROOT"; then
    echo "::endgroup::"
    note "- ❌ $fn: deploy failed. The previous version should still be live; nothing after $fn was deployed."
    exit 1
  fi
  echo "::endgroup::"
  if smoke "$fn"; then
    note "- ✅ $fn: deployed, smoke ok"
    continue
  fi

  note "- ❌ $fn: smoke failed after deploy"
  if [[ -z "${ROLLBACK_TO:-}" || "$ROLLBACK_TO" =~ ^0+$ ]] || ! git -C "$ROOT" cat-file -e "${ROLLBACK_TO}^{commit}" 2>/dev/null; then
    note "  No previous deploy to roll back to (a run with named functions, or none on record). Roll back by hand: scripts/deploy/README.md, \"Rolling back\"."
    exit 1
  fi
  if ! git -C "$ROOT" cat-file -e "${ROLLBACK_TO}:supabase/functions/$fn/index.ts" 2>/dev/null; then
    note "  $fn did not exist at $ROLLBACK_TO: nothing to roll back to. Check it by hand."
    exit 1
  fi
  PREV="$(mktemp -d)/prev"
  git -C "$ROOT" worktree add --quiet --detach "$PREV" "$ROLLBACK_TO"
  echo "::group::rollback $fn to ${ROLLBACK_TO:0:7}"
  if deploy "$fn" "$PREV" && smoke "$fn"; then
    echo "::endgroup::"
    note "  Rolled back to ${ROLLBACK_TO:0:7}: smoke ok."
  else
    echo "::endgroup::"
    note "  Rollback to ${ROLLBACK_TO:0:7} FAILED too. Check the function in the Supabase dashboard now."
  fi
  git -C "$ROOT" worktree remove --force "$PREV" || true
  exit 1
done
note "All deployed: ${LIST[*]}"
