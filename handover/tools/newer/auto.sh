#!/bin/bash
# auto.sh <seconds>: goes on with $LAB/queue (branch|title|body file), one pull request at a time. Stops at the first failure.
cd $LAB/wt-queue; R=repos/SamuelPinoP/All-Floors-AI; Q=$LAB/queue; CUR=$LAB/current
end=$((SECONDS+$1)); say() { echo "$(TZ=America/New_York date +%H:%M) $*"; }
while [ $SECONDS -lt $end ]; do
  IFS='|' read -r branch title body < $Q || { say "queue empty"; exit 0; }
  if [ ! -s $CUR ]; then
    git fetch -q origin main; git checkout -q feature/$branch && git merge -q --no-edit origin/main || { say "merge conflict in $branch"; exit 3; }
    git push -q origin feature/$branch 2>/dev/null || { say "push failed"; exit 3; }
    gh api $R/pulls -f title="$title" -f head=feature/$branch -f base=main -F body=@$LAB/pr/$body --jq .number > $CUR || { cat $CUR; rm $CUR; exit 3; }
    say "opened #$(cat $CUR) for $branch"; sleep 45
  fi
  pr=$(cat $CUR); sha=$(git rev-parse origin/feature/$branch)
  read open failed all < <(gh api "$R/commits/$sha/check-runs?per_page=100" --jq '[([.check_runs[]|select(.status!="completed")]|length),([.check_runs[]|select(.conclusion=="failure" or .conclusion=="timed_out" or .conclusion=="cancelled")]|length),(.check_runs|length)]|@tsv')
  if [ "${failed:-0}" -gt 0 ]; then say "#$pr FAILED"; gh api "$R/commits/$sha/check-runs?per_page=100" --jq '.check_runs[]|select(.conclusion=="failure" or .conclusion=="timed_out" or .conclusion=="cancelled")|[.name,.details_url]|@tsv'; exit 2; fi
  if [ "${open:-1}" = 0 ] && [ "${all:-0}" -gt 12 ]; then
    ci=$(gh api "$R/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1" --jq '.workflow_runs[0]|.status+" "+(.conclusion//"")')
    if [ "$ci" = "completed success" ]; then
      m=$(bash $LAB/mergeif.sh $pr feature/$branch | tr '\n' ' '); say "#$pr: $m"
      case "$m" in *true*) sed -i 1d $Q; rm -f $CUR; git fetch -q origin main;; *) exit 4;; esac; continue
    fi
    case "$ci" in completed*) say "main is not green: $ci"; exit 5;; esac; w="main's CI $ci"
  fi
  sleep 20
done
say "#$pr open $open failed $failed of $all ${w:-}"; gh api "$R/issues?state=open&sort=created&direction=desc&per_page=6" --jq '.[]|select(.pull_request==null)|select(.number>558)|"NEW ISSUE #\(.number) \(.title)"'
gh api $R/releases/latest --jq '.tag_name'
gh api "$R/actions/runs?branch=feature/546-updates&event=workflow_dispatch&per_page=4" --jq '.workflow_runs[]|select(.conclusion!="cancelled")|[.name,.status,.conclusion,.id]|@tsv'
