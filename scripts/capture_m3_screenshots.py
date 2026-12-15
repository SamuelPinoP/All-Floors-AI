"""Capture Milestone 3 screenshots from the running app.

Requires the backend on 127.0.0.1:8000 with the three M3 sample projects.
Uses Playwright Chromium at 1600x900 CSS pixels and 1.25 device pixel ratio,
matching the earlier portfolio captures (2000x1125 output).
"""

from __future__ import annotations

from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "portfolio" / "screenshots"
BASE = "http://127.0.0.1:8000"

PROJECTS = {
    "neon": "Neon Vertigo",
    "alpine": "Glacier Research Valley",
    "harbor": "Whitewashed Harbor",
}


def open_project(page: Page, name: str) -> None:
    row = page.locator(".project-row").filter(has_text=name).first
    row.click()
    page.wait_for_function(
        "() => document.querySelector('.render-badge')?.textContent?.includes('ASSETS v1')",
        timeout=20000,
    )
    page.wait_for_timeout(2200)


def focus_object(page: Page, label: str, category: str | None = None) -> None:
    if category and page.locator(".hierarchy-row").filter(has_text=label).count() == 0:
        page.locator(".hierarchy-head").filter(has_text=category).first.click()
        page.wait_for_timeout(300)
    row = page.locator(".hierarchy-row").filter(has_text=label).first
    row.scroll_into_view_if_needed()
    row.click()
    page.wait_for_timeout(400)
    page.locator(".selection-strip .icon-btn").last.click()
    page.wait_for_timeout(1400)


def shot(page: Page, name: str) -> None:
    page.wait_for_timeout(500)
    page.screenshot(path=str(OUT / name))
    print("saved", name)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(
            viewport={"width": 1600, "height": 900},
            device_scale_factor=1.25,
        )
        errors: list[str] = []
        page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(2500)

        open_project(page, PROJECTS["neon"])
        shot(page, "19-m3-neon-vertigo.png")

        focus_object(page, "Block 01", "Buildings")
        shot(page, "20-m3-neon-tower.png")

        # Inspector: art direction and asset engine evidence
        page.locator(".inspector-tabs button").filter(has_text="Blueprint").first.click()
        page.locator(".section-head").filter(has_text="Asset engine").first.scroll_into_view_if_needed()
        page.locator(".inspector-scroll").evaluate("el => { el.scrollTop = el.scrollHeight; }")
        page.wait_for_timeout(500)
        shot(page, "25-m3-asset-panel.png")

        # Plan: 10 executable operations, 1 reserved
        page.locator(".inspector-tabs button").filter(has_text="Plan").first.click()
        page.locator(".inspector-scroll").evaluate("el => { el.scrollTop = 0; }")
        page.wait_for_timeout(500)
        shot(page, "26-m3-plan.png")
        page.locator(".task-row").filter(has_text="Generate detailed asset meshes").first.scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        shot(page, "27-m3-plan-detail.png")

        open_project(page, PROJECTS["alpine"])
        shot(page, "21-m3-alpine-valley.png")
        focus_object(page, "Pine 001", "Vegetation")
        shot(page, "22-m3-alpine-pines.png")
        focus_object(page, "Residence 01", "Buildings")
        shot(page, "29-m3-alpine-station.png")

        open_project(page, PROJECTS["harbor"])
        shot(page, "23-m3-harbor-town.png")
        focus_object(page, "Residence 01", "Buildings")
        shot(page, "28-m3-harbor-residence.png")
        focus_object(page, "Palm 001", "Vegetation")
        shot(page, "24-m3-harbor-palms.png")

        browser.close()
        if errors:
            print("BROWSER CONSOLE ERRORS:")
            for message in errors[:10]:
                print(" -", message)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
