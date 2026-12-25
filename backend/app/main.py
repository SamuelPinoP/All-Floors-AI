"""All Floors AI application entry point."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api import router
from app.config import Settings, default_settings
from app.first_run_model import LocalAiSetup
from app.hardware import snapshot, start_gpu_refresh
from app.llm.client import LocalModelManager
from app.maker.jobs import ObjectMaker
from app.sample import ensure_sample
from app.security import LocalHostOnlyMiddleware
from app.services.generation import GenerationService
from app.store import Store

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
)
log = logging.getLogger("prompt2world")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or default_settings()
    settings.ensure_dirs()

    store = Store(settings.db_path)
    store.init()
    manager = LocalModelManager(settings)
    service = GenerationService(settings, store, manager)
    local_ai = LocalAiSetup(settings)
    maker = ObjectMaker(settings, store, manager)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        # Take the first GPU reading now, so the studio's first System call has it.
        start_gpu_refresh()
        # Warm the first system response while the studio is starting.
        await asyncio.gather(asyncio.to_thread(snapshot), manager.probe())
        created = ensure_sample(store)
        if created:
            log.info("Seeded sample project '%s'", created["name"])
        log.info("All Floors AI %s ready · data=%s", __version__, settings.data_dir)
        yield
        # A download that is under way stops between two pieces and keeps what it has.
        await asyncio.to_thread(local_ai.pause, 5)
        await maker.shutdown()
        await manager.shutdown()

    app = FastAPI(
        title="All Floors AI",
        version=__version__,
        description="Local AI-generated 3D environments, from prompt to editable scene.",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.store = store
    app.state.manager = manager
    app.state.generation = service
    app.state.local_ai = local_ai
    app.state.maker = maker

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
        allow_origin_regex=r"^http://(127\.0\.0\.1|localhost):\d+$",
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added last, so it runs first: a request for another host never reaches CORS or a route.
    app.add_middleware(LocalHostOnlyMiddleware, allowed_hosts=settings.allowed_hosts)
    app.include_router(router)

    index = settings.frontend_dist / "index.html"
    if index.is_file():
        app.mount("/", StaticFiles(directory=str(settings.frontend_dist), html=True), name="ui")
    else:

        @app.get("/", response_class=HTMLResponse)
        async def missing_ui() -> str:
            return (
                "<!doctype html><html><body style='font-family:system-ui;background:#0b0e13;color:#e6edf7;"
                "padding:48px;line-height:1.6'><h1>All Floors AI backend is running</h1>"
                "<p>The frontend build is not present yet.</p>"
                "<pre style='background:#131a24;padding:16px;border-radius:8px'>"
                "cd frontend\nnpm install\nnpm run build\n"
                "# then restart the backend, or run npm run dev for hot reload</pre>"
                "<p>API docs: <a style='color:#4cc2ff' href='/docs'>/docs</a></p></body></html>"
            )

    return app


app = create_app()
