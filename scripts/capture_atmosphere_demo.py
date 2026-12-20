"""Capture the two atmosphere presets in isolated, locally generated scenes."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import httpx
from e2e_test import ROOT, free_port, wait_for_server
from playwright.sync_api import sync_playwright


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    out = parser.parse_args().out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="p2w-atmosphere-") as folder:
        port = free_port()
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, P2W_DATA_DIR=folder, P2W_MODEL_PATH=str(Path(folder) / "none.gguf"),
                   P2W_LLAMA_SERVER=str(Path(folder) / "none.exe"), P2W_LLAMA_PORT=str(free_port()),
                   P2W_AUTO_START_MODEL="0")
        with (out / "capture.log").open("w", encoding="utf-8") as log:
            server = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
                 "--host", "127.0.0.1", "--port", str(port)], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
            )
            try:
                wait_for_server(server, base)
                with sync_playwright() as playwright, httpx.Client(base_url=base, timeout=180) as client:
                    browser = playwright.chromium.launch(args=["--enable-unsafe-swiftshader"])
                    page = browser.new_page(viewport={"width": 1600, "height": 900})
                    for name, prompt in [
                        ("Sunlit valley", "Generate a sunlit alpine valley with rolling hills, a winding river and 90 pine trees."),
                        ("Rainy forest", "Generate a lush forest valley with a lake, a river and 180 pine trees."),
                    ]:
                        response = client.post("/api/projects", json={"name": name})
                        response.raise_for_status()
                        project_id = response.json()["id"]
                        response = client.post(f"/api/projects/{project_id}/blueprint", json={"prompt": prompt})
                        response.raise_for_status()
                        response = client.post(f"/api/projects/{project_id}/edits", json={
                            "commands": [{"type": "apply_atmosphere_preset", "name": name}],
                        })
                        response.raise_for_status()
                        project_name = response.json()["project"]["name"]
                        page.goto(base)
                        page.get_by_role("button", name="Projects and objects").click()
                        page.locator(".project-row").filter(has_text=project_name).first.click()
                        page.locator(".viewport canvas").first.wait_for(timeout=60_000)
                        page.wait_for_timeout(3000)
                        page.add_style_tag(content=".viewport > :not(.viewport-host), .stage-column > :not(.viewport) { display: none !important; }")
                        page.mouse.move(800, 450)
                        page.mouse.wheel(0, -450)
                        page.wait_for_timeout(1500)
                        page.locator(".viewport canvas").first.screenshot(path=str(out / (name.lower().replace(" ", "-") + ".png")),
                                                                          timeout=60_000)
                    browser.close()
            finally:
                server.terminate()
                try:
                    server.wait(15)
                except subprocess.TimeoutExpired:
                    server.kill()


if __name__ == "__main__":
    main()
