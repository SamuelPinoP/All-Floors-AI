#!/bin/bash
# mergeif.sh <PR> <branch>: merges only what was tested, once "All checks passed" is a success.
cd $REPO; R=repos/SamuelPinoP/All-Floors-AI
git fetch -q origin main "$2"; H=$(git rev-parse "origin/$2")
[ "$(git merge-tree --write-tree origin/main "$H")" = "$(git rev-parse "$H^{tree}")" ] || { echo "main has something this branch lacks"; exit 1; }
for i in 1 2 3 4 5; do st=$(gh api "$R/commits/$H/check-runs?per_page=100" --jq '[.check_runs[]|select(.name=="All checks passed")][0].conclusion'); [ -n "$st" ] && [ "$st" != null ] && break; sleep 11; done
echo "checks: $st"; [ "$st" = success ] && gh api -X PUT "$R/pulls/$1/merge" -f merge_method=merge -f sha="$H" --jq '.merged,.sha'
