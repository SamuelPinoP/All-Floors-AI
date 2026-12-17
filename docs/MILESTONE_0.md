# Milestone 0 — Application Foundation

> Milestone numbers after M3 in this dated report follow the original plan. The [roadmap board](https://github.com/users/SamuelPinoP/projects/6) now holds the plan (#43).

**Status:** Complete (2026-12-11)

## Goal

A professional, local application shell: create and save projects, enter prompts, inspect a 3D environment, and see clear status and errors. No AI required for this milestone.

## Acceptance criteria

| Requirement | Status | Evidence |
|---|---|---|
| React frontend | Done | `frontend/src/`, Vite + TypeScript + React 18 |
| Backend API | Done | `backend/app/api.py`, FastAPI on `127.0.0.1:8000` |
| Local application startup | Done | one Uvicorn command; backend serves the built UI |
| Project creation | Done | `POST /api/projects`; **+** button in the project rail |
| Prompt input | Done | composer below the viewport, 2000-character limit |
| Project saving and loading | Done | SQLite `backend/data/prompt2world.db`; project rail reloads saved projects |
| Interactive 3D viewport | Done | Three.js orbit/zoom/pan, selection, focus, wireframe, top and reset views |
| Basic environment hierarchy | Done | buildings, props, vegetation, roads and water groups with object counts |
| Application status and error reporting | Done | status bar, boot screen, error toast, model state, SSE stage errors |
| Attractive professional interface | Done | dark studio layout, project rail, viewport, inspector, performance panel |

## Deliverables

- Runnable frontend and backend.
- Bundled **Neon Harbor** sample project (curated, not AI-generated).
- Project export as JSON (`GET /api/projects/{id}/export`).
- Automated backend tests.
- Screenshots in `portfolio/screenshots/`.
- Demo instructions in `docs/DEMO_SCRIPT.md`.
- This report.

## Demo (Milestone 0)

1. Start the backend and open `http://127.0.0.1:8000`.
2. The Neon Harbor sample is already loaded. Orbit the camera and select a building.
3. Click **+**, name the project, and type a prompt.
4. Click **Generate**. The app saves the result and reloads it from SQLite after a refresh.
5. Open **Plan** and **Checks** to see the registered operations and validation results.

The sample is labelled `CURATED SAMPLE` in the Checks tab. It is not presented as AI output.

## Verification

- `cd backend && ../.venv/Scripts/python.exe -m pytest -q` → **66 passed**.
- `cd frontend && npm run build` → production build passes.
- Real browser session at 1600×900 CSS pixels (2000×1125 captures): project creation, generation, selection, model load/unload, rebuild, export.
- Screenshots: `01-studio-overview.png`, `08-empty-project.png`, `09-history.png`, `10-curated-sample.png`.

## Known gaps

- No installer or portable package. That is Milestone 10.
- No video recording. The script is in `docs/DEMO_SCRIPT.md`.
- The viewport is a blockout preview, not final assets.
- The sample's history is empty in the current development database because it was seeded before the history feature. New installs record the sample generation.
