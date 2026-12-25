# Security

All Floors AI runs on your own PC. Its server listens on `127.0.0.1` only, and prompts, projects and models stay on the machine.

## Report a problem

Please don't open a public issue for a security problem. Use **[Report a vulnerability](https://github.com/SamuelPinoP/All-Floors-AI/security/advisories/new)** on the Security tab. Only the owner sees the report.

Say which version you used (the studio shows it at the bottom), what you did and what happened. A small example helps. The conversation stays private there until a fix is out.

## Which versions get fixes

Fixes go into `main` and the next release. Older versions aren't patched, so update to the newest one.

## What counts

- Anything that lets another website, program or device reach the app or your projects.
- A project file, import or prompt that runs code or reads files outside the app's folder.
- An installer or download that isn't what the release page says it is.

## What the project does by itself

- [Code scanning](.github/workflows/code-scanning.yml) reads every pull request.
- [Dependabot](.github/dependabot.yml) proposes package updates every week.
- The packaged app is built from [locked versions with checksums](backend/requirements.lock.txt).
- CI fails a change that adds a paid service or a server that other devices could reach.
