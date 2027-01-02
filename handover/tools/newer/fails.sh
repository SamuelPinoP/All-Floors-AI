#!/bin/bash
# fails.sh <run id>: what failed in each failed job
R=repos/SamuelPinoP/All-Floors-AI/actions
gh api $R/runs/$1/jobs --jq '.jobs[]|select(.conclusion=="failure")|[.id,.name]|@tsv' | while IFS=$'\t' read id name; do
 echo "== $name $id"; gh api $R/jobs/$id/logs > /tmp/j$id.txt; sed 's/^[0-9T:.-]*Z //' /tmp/j$id.txt | grep -n "^FAIL\|^\[FAIL\|FAILED\|##\[error\]\|AssertionError\|Error: " | cut -c1-600 | sort -u -k2 | head -14
done
