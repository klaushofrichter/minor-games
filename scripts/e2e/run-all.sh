#!/usr/bin/env bash
# Every browser check, as CI runs them. Each starts its own Table Host from .games-service (run scripts/games-service.sh
# first). Usage: scripts/e2e/run-all.sh [out-dir]; E2E_GAMES="last-card liars-dice" runs only those games' checks (CI on a pull
# request into main: the games it changes, E-067). E2E_SHARD=1 runs only the checks scripts/e2e/shards.txt puts in
# shard 1 (CI runs the shards as parallel jobs, E-078); without it every check runs. A check run on its own takes PORT
# for its Table Host (Skat SKAT_PORT, Backgammon's seats check SEATS_PORT and the next), to run beside other checks on
# the same machine. Each check's duration is logged, and written as a table to $GITHUB_STEP_SUMMARY when that is set.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=${1:-e2e-out}
mkdir -p "$OUT"
[ -d .games-service ] || { echo "run scripts/games-service.sh first" >&2; exit 1; }
GAMES=" ${E2E_GAMES:-all} "
SHARD=${E2E_SHARD:-}
# The game a check is for: the folder in games/ whose name begins the check's name (nebula_express_maps: nebula-express).
game_of() {
  local name=${1//_/-}
  until [ -d "games/$name" ]; do
    [[ "$name" == *-* ]] || { echo "shards.txt: no game in games/ for the check $1" >&2; return 1; }
    name=${name%-*}
  done
  echo "$name"
}
status=0
rows=()
while read -r check shard _; do
  [[ -z "$check" || "$check" == \#* ]] && continue
  [[ -z "$SHARD" || "$shard" == "$SHARD" ]] || continue
  game=$(game_of "$check")
  [[ "$GAMES" == " all " || "$GAMES" == *" $game "* ]] || continue
  script=scripts/e2e/$check.py
  echo "== $script"
  start=$SECONDS
  result=ok
  python3 "$script" "$OUT" || { status=1; result=failed; }
  took=$((SECONDS - start))
  echo "-- $check: ${took} s, $result"
  rows+=("| $check | $shard | $took | $result |")
done < scripts/e2e/shards.txt
summary="### Browser checks${SHARD:+, shard $SHARD}"$'\n\n'"| check | shard | seconds | result |"$'\n'"|---|---|--:|---|"
for row in "${rows[@]}"; do summary+=$'\n'"$row"; done
[ ${#rows[@]} -gt 0 ] || summary+=$'\n'"| (none for this change) | | | |"
echo "$summary"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$summary" >> "$GITHUB_STEP_SUMMARY"
exit $status
