# Contributing

How to set up, run and check the project. The rules for people and agents are in [AGENTS.md](AGENTS.md); what the app does is in the [README](README.md) and [docs/HELP.md](docs/HELP.md), and how it works in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- Windows 11 (the app is Windows-first; the backend tests also run on Linux).
- Python 3.11 or newer (the owner uses 3.14).
- Node.js 20 or newer (CI uses 24).
- Git for Windows, which includes Git Bash for `scripts/setup-local-model.sh`.
- Optional, for the local AI model: an NVIDIA GPU with 8 GB of VRAM and about 7 GB of disk. Without it, the app uses its deterministic planner and labels the result **NOT AI**.

Everything is free. Nothing needs an account, a key or admin rights.

## First-time setup

From the repository folder, in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1 -Dev
```

It checks Python 3.11+ and Node.js 20+, creates `.venv`, installs `backend\requirements-dev.txt` (the app plus ruff), installs the studio's packages and builds the studio. It is safe to run again. `-SkipModel` skips the model question; `-Model` downloads it without asking.

Commits are public, so sign them with your GitHub `noreply` address, not a personal one (CI rejects other addresses). Your GitHub email settings show the address; set it for this clone:

```powershell
git config user.email "<id>+<login>@users.noreply.github.com"
```

The local model runtime and weights (more than 6 GB from the official llama.cpp and Qwen repositories, kept in `.runtime/`, which git ignores) are optional. `setup.ps1` asks; it runs `scripts/setup-local-model.sh` with Git Bash.

For download development, `python scripts/stage_local_model.py` stages the
same files in `.runtime/model-staging`. Run it again after an interruption to
resume. It leaves files in staging and does not install or activate the model.
The studio offers the optional local model after the first world, on a PC with an
8 GB NVIDIA card. The window's menu opens the same card at any time. The staging
command above does not install or activate the downloaded files.

## Build the portable Windows package

On Windows x64, use 64-bit Python 3.14 and Node.js 20 or newer. From the repository folder after contributor setup, run

```powershell
.\.venv\Scripts\python.exe scripts\build_portable.py
.\.venv\Scripts\python.exe scripts\smoke_portable.py .runtime\portable\All-Floors-AI-windows-x64.zip
```

The build downloads the approved embedded Python distribution, builds the studio, and packages the backend and its dependencies. The folder and ZIP are written under `.runtime/portable`. Use `--output` to choose a fresh directory. `--skip-studio-build` uses an existing studio build and installed frontend packages. `--python-archive` accepts a local copy of the approved Python ZIP.

The package installs the exact versions and checksums in `backend/requirements.lock.txt`, so two builds of one version hold the same packages. After changing `backend/requirements.txt`, run `.\.venv\Scripts\python.exe scripts\lock_requirements.py` and commit the new lock file.

Extract the ZIP and double-click `start.bat`. The portable folder's `README.txt` explains how to create the per-user Start menu shortcut and remove the app. The package contains no model weights or existing projects.

To build the single Windows installer from the extracted portable folder, run

```powershell
.\.venv\Scripts\python.exe scripts\build_installer.py .runtime\portable\All-Floors-AI
.\.venv\Scripts\python.exe scripts\smoke_installer.py .runtime\installer\All-Floors-AI-Setup.exe
```

A studio that runs from its source code makes games for the browser only. To let it make Windows apps too, build the
window for them after the studio itself: `.\.venv\Scripts\python.exe scripts\build_installer.py --game-app`.

The build uses the Windows .NET Framework C# compiler and downloads the pinned
WebView2 SDK from NuGet. Use `--webview2-sdk` with an extracted SDK to build
from a local copy. The installer embeds the
portable application and creates a desktop and a Start menu icon for the current user. The
original tower icon can be rebuilt with
`powershell -ExecutionPolicy Bypass -File packaging\windows\installer\Draw-TowerIcon.ps1`.
Choose a fresh output directory with `--output` when rebuilding.

Opened with no options, setup installs straight away. `--install-dir`,
`--desktop-dir`, `--start-menu-dir`, `--no-launch` and `--close-running` make it
work without a window. The smoke test uses them in a temporary folder. CI adds
`--one-click`, which opens setup the way a double-click does, on a clean Windows
profile, with the studio open and over an older release. Don't use that flag on
your own PC: it installs in your profile and changes your desktop.

A version tag publishes the same installer by itself: see [Releases](#releases).

## Run

```powershell
powershell -ExecutionPolicy Bypass -File start.ps1
```

It starts the backend on http://127.0.0.1:8000, which serves the built studio, and opens it in the browser (`-NoBrowser` to skip, `-Port 8001` for another port). `start.bat` does the same on double-click. Underneath it runs:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

For hot reload while you work on the studio, keep the backend running and start Vite in a second terminal, then open http://127.0.0.1:5173:

```powershell
npm --prefix frontend run dev
```

Projects are saved in `backend/data/prompt2world.db`.

## Checks

Run these on the final commit before you open or update a PR, and copy their real numbers into the PR. CI runs the same ones.

| Check | Command (from the repository folder) |
|---|---|
| Backend lint | `.\.venv\Scripts\python.exe -m ruff check backend` |
| Backend tests | `.\.venv\Scripts\python.exe scripts\run_backend_tests.py` |
| Studio type-check and build | `npm --prefix frontend run build` |
| Studio lint | `npm --prefix frontend run lint` |
| Studio unit tests | `npm --prefix frontend test` |
| Local-only and zero-cost guard | `.\.venv\Scripts\python.exe scripts\check_local_only.py` |
| 3D models (scale, maps, detail levels, collision, size) | `.\.venv\Scripts\python.exe art\catalog.py --check` |
| Roadmap matches the board (needs the GitHub CLI, signed in) | `.\.venv\Scripts\python.exe scripts\check_roadmap.py` |
| Repository hygiene | `.\.venv\Scripts\python.exe scripts\check_repo_hygiene.py --pr-base main --commits origin/main..HEAD` |
| Demo smoke test | `.\.venv\Scripts\python.exe scripts\smoke_test.py` |
| Browser end-to-end test | `.\.venv\Scripts\python.exe scripts\e2e_test.py` |

- The backend tests run one file per processor core at a time, because the terrain engine is pure Python and one pytest process would use a single core. Its last lines name the slowest files and the total. For one file or one test, use pytest itself: `cd backend; ..\.venv\Scripts\python.exe -m pytest tests\test_units.py`. `pytest.ini` already passes `-q`, so don't add another: a second one hides the "N passed" line.
- The smoke test needs the studio build. It starts the real app on a free port with a throwaway data folder, opens the studio, turns a prompt into a scene and downloads the terrain export and a Godot project. By default it switches the local model off so it's fast and repeatable; add `--use-local-model` to run the same path through the model.
- The browser end-to-end test needs Playwright once: `.\.venv\Scripts\python.exe -m pip install -r backend\requirements-e2e.txt`, then `.\.venv\Scripts\python.exe -m playwright install chromium --only-shell` (about 300 MB, in `%LOCALAPPDATA%\ms-playwright`, outside the repository). It starts the app like the smoke test, then runs one small test per thing a person does in the studio, each with its own project and page, so a failure names what broke: prompt to scene, play, chat with undo and redo, materials, plants, water, atmosphere, moving things by hand, naming and hiding them, exports, the whole first run with the keyboard alone, and every screen as a screen reader hears it and at twice the size. `--list` shows their names and `--only play chat` runs just those. The first one checks that the studio's object count matches the API, that the viewport counts triangles and draw calls, and that the canvas isn't one flat colour. It prints where it saved the screenshots and, for a failed test, `trace-<name>.zip`; `--out <folder>` picks the folder. Run it after changing the studio or the viewport.
- The viewport benchmark isn't a check, because CI has no graphics card. Run it on a PC that has one after a change to what the viewport draws: `.\.venv\Scripts\python.exe -m playwright install chromium` once, then `.\.venv\Scripts\python.exe scripts\benchmark_viewport.py`. It opens a window for about three minutes and compares the result with the [speed budget](docs/ARCHITECTURE.md#speed).
- No test downloads or loads model weights. The model path is tested against a small fake llama-server.

## Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`, on GitHub's runners, which are free for a public repository.

| Job | What it proves |
|---|---|
| Local-only and zero-cost guard | No paid AI package or API host, and no server listening beyond 127.0.0.1. Its hygiene step also fails on tracked build output, home-folder paths or personal email addresses, a non-ASCII character in a `.ps1` or `.bat` script, a workflow action that isn't pinned to a commit, a pull request whose base isn't `main`, and commits whose email isn't a GitHub `noreply` one |
| Lint, unit-test and build the studio | The studio passes ESLint with no warning (typescript-eslint and the React hooks rules) and its Vitest unit tests, type-checks and builds. The browser test runs this build |
| Backend lint and tests (Windows, Python 3.14) | The backend works on the owner's setup |
| Backend lint and tests (Linux, Python 3.11) | The backend works on the oldest Python docs/HELP.md promises |
| Build the studio and smoke-test the app | On Windows, `setup.ps1` installs and builds from nothing, `start.ps1` starts the app and closing it frees the port, the export and viewport asset builders match, and the app goes from prompt to scene and object export end to end |
| Browser end-to-end test (four parts at once) | The studio in Chromium turns a prompt into a scene the viewport really draws, and play, chat, undo and the editors work; the screenshots, and the trace of a failed test, are uploaded as the `e2e-screenshots-…` artifacts |
| All checks passed | Every job above succeeded. A failed, skipped or cancelled job fails it |

[`look.yml`](.github/workflows/look.yml) runs on `main`, and on a pull request when it gets the label `pictures` (add it once, with the last change: a set takes about half an hour). It takes pictures of the six audit worlds and the main screens, and shows them before and after in one comment on the pull request. The pictures of `main` are on the [`look` branch](https://github.com/SamuelPinoP/All-Floors-AI/tree/look). It asks for a look and isn't a required check. To take them yourself: `.\.venv\Scripts\python.exe scripts\capture_look.py --out look`.

[`portable-windows.yml`](.github/workflows/portable-windows.yml) packs the app, installs it and opens it on Windows: on `main` once CI has passed there, to release it, and on a pull request that changes how it's packed or its packages.

[`code-scanning.yml`](.github/workflows/code-scanning.yml) runs GitHub's free scanner, CodeQL, on the same events and once a week. [Dependabot](.github/dependabot.yml) opens grouped update pull requests every Monday for npm, pip and the actions; they go through the same checks.

The smoke test and the browser test write tables to the run's summary page, and the browser test links its screenshot there. A ruleset can require these checks by name before merging (#5), so renaming a job means updating the ruleset.

## Settings

Every setting has a default; override it with an environment variable.

| Variable | Default | What it does |
|---|---|---|
| `P2W_DATA_DIR` | `backend/data` | Where projects are saved |
| `P2W_FRONTEND_DIST` | `frontend/dist` | The built studio the backend serves |
| `P2W_LLAMA_SERVER` | `.runtime/llama/llama-server.exe` | The llama.cpp server binary |
| `P2W_MODEL_PATH` | `.runtime/models/Qwen3VL-8B-Instruct-Q4_K_M.gguf` | The model weights |
| `P2W_MMPROJ_PATH` | `.runtime/models/mmproj-Qwen3VL-8B-Instruct-F16.gguf` | The vision projector (not used yet) |
| `P2W_LLAMA_PORT` | `8080` | The port llama-server listens on, on 127.0.0.1 |
| `P2W_LLAMA_CTX` | `8192` | The model's context window in tokens |
| `P2W_LLM_TIMEOUT` | `240` | Seconds allowed for one model reply |
| `P2W_STORY_HEIGHT_M` | `3.0` | Metres per story or floor when converting human size phrases |
| `P2W_AUTO_START_MODEL` | `1` | `0` stops the app from loading the model on its own |
| `P2W_ALLOW_HEURISTIC` | `1` | `0` turns off the deterministic fallback, so a missing model is an error |

## Releases

**Every change to the app is released by itself.** When CI has passed on `main`, [`portable-windows.yml`](.github/workflows/portable-windows.yml) takes the next number (0.5.1, 0.5.2, …), builds the installer, installs it and opens the studio on Windows, then publishes the release with the installer, its SHA-256 and the titles of the merged pull requests as notes. So give a pull request a title that says what changes for the user. When several merges land close together, only the newest becomes a version. A change to docs, tests or checks makes none, and when a build or test fails nothing is published. The number isn't written back to `backend/app/__init__.py`: the build stamps it.

**A milestone** gets a number and notes of its own (AGENTS.md, "Always demoable"):

1. Every issue in the milestone is closed, and CI on `main` is green.
2. In a pull request, set `__version__` in `backend/app/__init__.py` to a number above the newest release, and write `portfolio/release_notes/v<version>.md`: what works, how to install and the honest limits. The packaging build fails while the notes are missing. After the merge it's published like any other version.
3. A version with a suffix, such as `0.6.0-preview.1`, is published when the owner tags its commit on `main` with `v<version>`. It becomes a pre-release and doesn't replace the latest one.
4. Attach screenshots and the 60–90 s recording to the release.

A published file is never replaced: fix a bad release with a new version.
