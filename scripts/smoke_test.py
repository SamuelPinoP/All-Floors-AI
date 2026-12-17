"""Smoke test: prove the app a recruiter would download still works end to end.

Starts the real backend with the built studio, then walks the main path the way
a person would: open the studio, create a project, turn a prompt into a scene
and download the terrain export plus one detailed per-object OBJ/MTL export.
It uses a throwaway data folder, so your own projects are never touched.

By default the local AI model is switched off, so the test is fast, needs no
GPU and checks the labelled deterministic fallback that every user gets
without the model. Pass --use-local-model to run the same path through the
local model when it is installed.

Usage (from the repository root, after `npm --prefix frontend run build`):

    .venv/Scripts/python.exe scripts/smoke_test.py
    .venv/Scripts/python.exe scripts/smoke_test.py --use-local-model

Exits 0 when every step passes and 1 otherwise. CI runs it on every PR.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
PROMPT = "Generate a foggy pine valley at dawn with a river through the middle, rolling hills and 40 trees."


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class Steps:
    def __init__(self) -> None:
        self.rows: list[tuple[str, bool, str, float]] = []

    def run(self, label: str, check) -> object:
        started = time.perf_counter()
        try:
            detail, value = check()
            ok = True
        except Exception as exc:  # noqa: BLE001 - every failure becomes a readable row
            detail, value, ok = f"{type(exc).__name__}: {exc}", None, False
        self.rows.append((label, ok, str(detail), (time.perf_counter() - started) * 1000))
        print(f"[{'pass' if ok else 'FAIL'}] {label}: {detail}", flush=True)
        if not ok:
            raise SystemExit(1)
        return value

    def summary(self) -> str:
        lines = ["| Step | Result | Detail | Time |", "|---|---|---|---:|"]
        for label, ok, detail, ms in self.rows:
            lines.append(f"| {label} | {'pass' if ok else 'FAIL'} | {detail} | {ms:,.0f} ms |")
        return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--use-local-model",
        action="store_true",
        help="Leave the model settings alone, so an installed local model is used.",
    )
    parser.add_argument("--timeout", type=float, default=300.0, help="Seconds allowed for the generation.")
    args = parser.parse_args()

    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        print("The studio is not built. Run `npm --prefix frontend run build` first.", file=sys.stderr)
        return 1

    port = free_port()
    base = f"http://127.0.0.1:{port}"
    data_dir = Path(tempfile.mkdtemp(prefix="p2w-smoke-"))
    env = dict(os.environ, P2W_DATA_DIR=str(data_dir), PYTHONUNBUFFERED="1")
    if not args.use_local_model:
        # Point the model at files that don't exist and at a port nothing uses,
        # so neither an installed model nor a running llama-server is picked up.
        env.update(
            P2W_MODEL_PATH=str(data_dir / "no-model.gguf"),
            P2W_LLAMA_SERVER=str(data_dir / "no-llama-server.exe"),
            P2W_LLAMA_PORT=str(free_port()),
            P2W_AUTO_START_MODEL="0",
        )

    log_path = data_dir / "server.log"
    log = log_path.open("w", encoding="utf-8")
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
         "--host", "127.0.0.1", "--port", str(port)],
        cwd=ROOT,
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    steps = Steps()
    client = httpx.Client(base_url=base, timeout=30.0)
    try:
        def wait_for_server():
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                if server.poll() is not None:
                    raise RuntimeError(f"the server exited with code {server.returncode}")
                try:
                    if client.get("/api/health").status_code == 200:
                        return f"listening on {base}", None
                except httpx.HTTPError:
                    pass
                time.sleep(0.5)
            raise TimeoutError("no answer from /api/health within 60 s")

        steps.run("Backend starts", wait_for_server)

        def studio_page():
            response = client.get("/")
            response.raise_for_status()
            assert 'id="root"' in response.text, "the page has no React root"
            return "the built studio is served at /", None

        steps.run("Studio opens", studio_page)

        def system_info():
            started = time.perf_counter()
            data = client.get("/api/system").json()
            elapsed_ms = (time.perf_counter() - started) * 1000
            assert data["app"]["local_only"] is True, "the app no longer says it is local-only"
            # The studio polls this every 7 s; with no model server it must not wait for one (#12).
            assert elapsed_ms < 500, f"/api/system took {elapsed_ms:.0f} ms with no model server running"
            return f"model state: {data['model']['state']}, answered in {elapsed_ms:.0f} ms", data

        steps.run("System panel", system_info)

        def create_project():
            response = client.post("/api/projects", json={"name": "Smoke test"})
            assert response.status_code == 201, f"HTTP {response.status_code}"
            return f"project {response.json()['id']}", response.json()["id"]

        project_id = steps.run("Create a project", create_project)

        def generate():
            response = client.post(
                f"/api/projects/{project_id}/blueprint",
                json={"prompt": PROMPT},
                timeout=args.timeout,
            )
            assert response.status_code == 200, f"HTTP {response.status_code}: {response.text[:300]}"
            project = response.json()
            preview = project["preview"]
            objects = preview["stats"]["object_count"]
            assert objects > 0, "the scene has no objects"
            assert preview["terrain"]["resolution"] > 0, "the scene has no terrain"
            engine = project["engine"]
            if not args.use_local_model:
                assert engine["kind"] == "heuristic" and engine["ai"] is False, "fallback not labelled as NOT AI"
            label = "local AI" if engine.get("ai") else "deterministic fallback (labelled NOT AI)"
            return f"{objects} objects, terrain {preview['terrain']['resolution']}x{preview['terrain']['resolution']}, {label}", project

        steps.run("Prompt to scene", generate)

        def terrain_zip():
            response = client.get(f"/api/projects/{project_id}/terrain/export", timeout=60.0)
            assert response.status_code == 200, f"HTTP {response.status_code}"
            assert response.content[:2] == b"PK", "the download is not a ZIP file"
            return f"{len(response.content) / 1024:,.0f} KB ZIP", None

        steps.run("Terrain export", terrain_zip)

        def asset_zip():
            project = client.get(f"/api/projects/{project_id}").json()
            obj = next((item for item in project["preview"]["objects"] if item.get("asset")), None)
            assert obj is not None, "the scene has no detailed asset recipe"
            response = client.get(
                f"/api/projects/{project_id}/objects/{obj['id']}/asset", timeout=60.0
            )
            assert response.status_code == 200, f"HTTP {response.status_code}: {response.text[:300]}"
            with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
                names = set(archive.namelist())
                assert names == {"asset.obj", "asset.mtl", "metadata.json"}, names
                metadata = json.loads(archive.read("metadata.json").decode("utf-8"))
            assert metadata["triangles"] == obj["asset"]["triangles"], "export and preview counts differ"
            assert metadata["triangles"] > 0
            return (
                (
                    f"{obj['asset']['archetype']}, {metadata['triangles']:,} triangles, "
                    f"{len(names)} files, {len(response.content) / 1024:,.1f} KB ZIP"
                ),
                None,
            )

        steps.run("Object export", asset_zip)
    finally:
        client.close()
        server.terminate()
        try:
            server.wait(timeout=15)
        except subprocess.TimeoutExpired:
            server.kill()
        log.close()
        if steps.rows and not steps.rows[-1][1]:
            print("\nLast server output:\n" + log_path.read_text(encoding="utf-8", errors="replace")[-3000:])
        summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary_file:
            with open(summary_file, "a", encoding="utf-8") as handle:
                handle.write("### Demo smoke test\n\n" + steps.summary() + "\n")

    print("\n" + steps.summary())
    return 0


if __name__ == "__main__":
    # A Windows console uses cp1252; printing the server log on a failure must not crash the report.
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
