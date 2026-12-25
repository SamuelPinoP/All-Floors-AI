## What & why

<!-- What changed and why, in words someone who doesn't read the code can follow. "Fixes #N" only when this finishes the whole issue, otherwise "Part of #N". -->

## Testing evidence

<!-- Run each check on the PR's final commit (commands in CONTRIBUTING.md#checks) and copy the real numbers. Never round or guess. Name anything you didn't run and why. -->

| Check | Result |
|---|---|
| `ruff check backend` | |
| Backend tests (`scripts/run_backend_tests.py`) | passed / failed / time |
| Studio build (`npm --prefix frontend run build`) | |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | |
| Asset parity (`scripts/check_asset_parity.py`) | |
| Local-only guard (`scripts/check_local_only.py`) | |
| Roadmap check (`scripts/check_roadmap.py`) | |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | |
| Demo smoke test (`scripts/smoke_test.py`) | |
| Browser end-to-end test (`scripts/e2e_test.py`) | |

## Demo

- [ ] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

<!-- For visible changes: a screenshot or a short clip, and the prompt you used. -->

## Cost and privacy

- Cost: None
- New model or dependency: None <!-- name, license, download size, VRAM, and a link to the owner's OK -->
- Data leaving the PC: None

## QA

<!-- Steps a person takes in the studio to see this working: the action, the result to expect, and what it proves. Tick the ones you did yourself. -->

- [ ] Do this, and see that. *Proves …*
