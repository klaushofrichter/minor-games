#!/usr/bin/env bash
# Which games a pull request into main soaks and checks in a browser (E-067): the games whose folder it changes, or
# every game when it changes anything else that can affect them (scripts, tests, dependencies, the games-service ref,
# workflows). Documentation alone (docs/, Markdown at the top) changes no game. Prints `all`, or the game ids,
# space-separated (nothing: only documentation changed).
#   .github/scripts/changed-games.sh main
set -euo pipefail
files="$(git diff --name-only "origin/$1...HEAD")"
all=0
[ -z "$files" ] && all=1
while IFS= read -r f; do
  case "$f" in
    "" | games/*/* | docs/* | [^/]*.md) ;;
    *) all=1 ;;
  esac
done <<< "$files"
if [ "$all" = 1 ]; then
  echo all
else
  printf '%s\n' "$files" | sed -n 's#^games/\([^/]*\)/.*#\1#p' | sort -u | paste -sd ' ' -
fi
