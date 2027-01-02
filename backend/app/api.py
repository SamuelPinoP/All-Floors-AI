"""HTTP API. Local-only by default: bind the server to 127.0.0.1."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from collections.abc import Awaitable, Callable
from contextlib import suppress
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app import __version__
from app.clearing import build_clearing
from app.config import Settings
from app.engines.game_export import GameOptions, PlayerMissing, export_game, makes_windows_apps
from app.engines.play_export import export_godot
from app.engines.terrain_export import export_terrain_zip
from app.hardware import snapshot
from app.llm.client import ModelUnavailable
from app.maker.jobs import MAX_PICTURE, Job, ObjectMaker, kind_of
from app.sample import SAMPLE_PROMPT
from app.services import floor_files
from app.services import own_models
from app.services.asset_library import import_obj
from app.services.designs import NoDesign
from app.services.floors import PlaceRequest, TogetherRequest
from app.services.foliage import Coordinate
from app.services.generation import EventEmitter, GenerationError, ProjectNotFound
from app.services.picture_prompt import Grid
from app.services.characters import answer, greeting, persona_of
from app.services.scene_edits import SceneEditBatch, SceneEditError
from app.services.spells import MOST_KEPT, Spell, to_keep
from app.services.starters import starters
from app.services import handover, own_pictures, own_sounds, programs
from app.world_file import MAX_FILE_BYTES, WorldFileError

log = logging.getLogger("prompt2world.api")
router = APIRouter(prefix="/api")
# Fifteen minutes of stereo at the best quality.
MOST_SENT = 400_000_000
NO_FOLDER = "This folder is gone from your PC. Take the sound further once more."
MAX_PICTURE_BYTES = 500_000
# A dense city is about 60 MB.
MAX_WORLD_BYTES = 400_000_000


class TalkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    message: str = Field(min_length=1, max_length=400)
    # Where the person stands, x and z in metres, and the hour of the day there.
    here: tuple[float, float]
    hour: float = Field(default=12, ge=0, le=24)


async def _person(request: Request, project_id: str, person_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    project = await asyncio.to_thread(request.app.state.store.get, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    objects = (project.get("preview") or {}).get("objects") or []
    person = next((item for item in objects if item.get("id") == person_id and item.get("person")), None)
    if person is None:
        raise HTTPException(status_code=404, detail="That person isn't in this world any more.")
    return project, person


@router.get("/projects/{project_id}/people/{person_id}")
async def meet_person(project_id: str, person_id: str, request: Request) -> dict[str, Any]:
    """Who somebody is, what they say when you walk up to them, and what they remember."""
    project, person = await _person(request, project_id, person_id)
    turns = await asyncio.to_thread(request.app.state.store.talks, project_id, person_id)
    persona = persona_of(person, str((project.get("blueprint") or {}).get("theme") or ""))
    return {"persona": persona.model_dump(), "greeting": greeting(person, persona, turns), "turns": turns}


@router.post("/projects/{project_id}/people/{person_id}/talk")
async def talk_to_person(project_id: str, person_id: str, body: TalkRequest, request: Request) -> dict[str, Any]:
    """What somebody says back. What they agree to do is saved like any other edit, and can be undone."""
    state = request.app.state
    project, person = await _person(request, project_id, person_id)
    turns = await asyncio.to_thread(state.store.talks, project_id, person_id)
    said = await answer(project, person, body.message, turns, body.here, body.hour, state.manager,
                        state.settings.model_configured)
    changed = None
    if said.batch is not None:
        try:
            changed = (await state.generation.apply_edits(project_id, said.batch))["project"]
        except SceneEditError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    await asyncio.to_thread(state.store.remember, project_id, person_id, body.message, said.say, said.source)
    return {"say": said.say, "source": said.source, "project": changed}


@router.delete("/projects/{project_id}/people/{person_id}/talks")
async def forget_talks(project_id: str, person_id: str, request: Request) -> dict[str, Any]:
    return {"forgotten": await asyncio.to_thread(request.app.state.store.forget, project_id, person_id)}


class CreateProjectRequest(BaseModel):
    name: str | None = Field(default=None, max_length=60)


class RenameProjectRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class NewName(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")


class NewFloorRequest(BaseModel):
    """A map under a bigger world: described in words, cut from the land there, or a world that is there already."""

    model_config = ConfigDict(extra="forbid")

    how: Literal["words", "land", "world"]
    place: PlaceRequest
    name: str | None = Field(default=None, max_length=60)
    world_id: str | None = Field(default=None, max_length=40)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)


class PictureRequest(BaseModel):
    """A picture to look at, and the same picture as a small grid of colours, from the top left."""

    model_config = ConfigDict(extra="forbid")

    picture: str = Field(max_length=4_000_000, pattern=r"^data:image/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$")
    width: int = Field(ge=8, le=64)
    height: int = Field(ge=8, le=64)
    pixels: str = Field(max_length=20_000)


class GameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=60)
    author: str = Field(default="", max_length=60)
    about: str = Field(default="", max_length=240)
    goal: str | None = Field(default=None, min_length=1, max_length=80)
    collect: bool = False
    windows: bool = False
    # The finished models that stand in it, such as rocks and cars. The same goes for them.
    models: list[Annotated[str, Field(pattern=r"^[a-z0-9_]{1,40}/[a-z0-9_]{1,60}\.glb$")]] | None = Field(
        default=None, max_length=300)
    # The files its people are made from. The studio knows which; without them, all go along.
    people: list[Annotated[str, Field(pattern=r"^[a-z0-9-]{1,60}\.(bin|webp)$")]] | None = Field(
        default=None, max_length=300)


class ImportAssetRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    license: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=4_000_000)


class ChatEditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=1200)
    selected_object_id: str | None = Field(default=None, min_length=1, max_length=80)
    # The ground in the middle of the view, as x and z. New things go near it.
    looking_at: tuple[Coordinate, Coordinate] | None = None
    # Where Play begins and which way the player looks then, as x, z and the turn. An enemy to fight stands ahead of it.
    play_from: tuple[Coordinate, Coordinate, Coordinate] | None = None
    # Where the person looks from, as x and z, so that left and right are theirs.
    looking_from: tuple[Coordinate, Coordinate] | None = None

    @field_validator("message", mode="before")
    @classmethod
    def _clean_message(cls, value: object) -> str:
        if not isinstance(value, str):
            raise ValueError("message must be text.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("message cannot be blank.")
        return cleaned

    @field_validator("selected_object_id", mode="before")
    @classmethod
    def _clean_selection(cls, value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("selected_object_id must be text.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("selected_object_id cannot be blank.")
        return cleaned


def _settings(request: Request) -> Settings:
    return request.app.state.settings


@router.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "service": "prompt2world", "version": __version__}


@router.get("/system")
async def system(request: Request) -> dict[str, Any]:
    settings = _settings(request)
    manager = request.app.state.manager
    model = await manager.probe()
    # snapshot() reads RAM and CPU and returns the latest GPU reading; keep it off the event loop.
    hardware = await asyncio.to_thread(snapshot)
    return {
        "app": {
            "name": "All Floors AI",
            "version": __version__,
            "milestone": "Milestones 0-3",
            "license": "MIT",
            "local_only": True,
            "data_folder": str(settings.data_dir.resolve()),
        },
        "hardware": hardware,
        "model": model.to_dict(),
        "capabilities": {
            "local_llm": settings.model_configured,
            "vision_projector": settings.mmproj_path.is_file(),
            "vision_enabled": False,
            "heuristic_fallback": settings.allow_heuristic_fallback,
            "procedural_assets": True,
            "asset_export": True,
            "blockout_preview": False,
            "glb_export": False,
        },
        "demo": {"sample_prompt": SAMPLE_PROMPT},
    }


@router.post("/system/model/load")
async def load_model(request: Request) -> dict[str, Any]:
    manager = request.app.state.manager
    try:
        status = await manager.start()
        return status.to_dict()
    except ModelUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - surface a clear runtime message
        log.exception("Model load failed")
        raise HTTPException(status_code=500, detail=f"Model load failed: {exc}") from exc


@router.post("/system/model/unload")
async def unload_model(request: Request) -> dict[str, Any]:
    status = await request.app.state.manager.stop()
    return status.to_dict()


@router.get("/local-ai")
def local_ai(request: Request) -> dict[str, Any]:
    """Where the optional local AI download stands."""
    return request.app.state.local_ai.status()


@router.post("/local-ai/start")
def start_local_ai(request: Request) -> dict[str, Any]:
    return request.app.state.local_ai.start()


@router.post("/local-ai/pause")
def pause_local_ai(request: Request) -> dict[str, Any]:
    return request.app.state.local_ai.pause()


MakerPart = Literal["objects", "words"]


def _maker_status(request: Request) -> dict[str, Any]:
    maker: ObjectMaker = request.app.state.maker
    return {"problem": maker.problem(snapshot(), os.name == "nt"),
            "parts": {name: setup.status() for name, setup in maker.setups.items()},
            "job": maker.job.said() if maker.job else None}


@router.get("/maker")
def object_maker(request: Request) -> dict[str, Any]:
    """Whether this PC can make objects from pictures and words, its downloads, and the object being made."""
    return _maker_status(request)


@router.post("/maker/{part}/start")
def start_maker_setup(part: MakerPart, request: Request) -> dict[str, Any]:
    status = _maker_status(request)
    if status["problem"]:
        raise HTTPException(status_code=409, detail=status["problem"])
    request.app.state.maker.setups[part].start()
    return _maker_status(request)


@router.post("/maker/{part}/pause")
def pause_maker_setup(part: MakerPart, request: Request) -> dict[str, Any]:
    request.app.state.maker.setups[part].pause()
    return _maker_status(request)


@router.post("/projects/{project_id}/make", status_code=202)
async def make_object(
    project_id: str,
    request: Request,
    name: Annotated[str, Query(min_length=1, max_length=80)],
    height_m: Annotated[float, Query(gt=0.01, le=own_models.MAX_SIZE_M, allow_inf_nan=False)] = 1.0,
    words: Annotated[str, Query(max_length=400)] = "",
) -> dict[str, Any]:
    """Starts an object: from the picture that is sent, or from words when none is."""
    picture = bytearray()
    async for chunk in request.stream():
        picture += chunk
        if len(picture) > MAX_PICTURE:
            raise HTTPException(status_code=413, detail="Choose a picture up to 20 MB.")
    if picture and kind_of(bytes(picture)) is None:
        raise HTTPException(status_code=415, detail="Choose a PNG, JPEG or WebP picture.")
    if not picture and not words.strip():
        raise HTTPException(status_code=422, detail="Choose a picture, or say what to make.")
    if await asyncio.to_thread(request.app.state.store.get, project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    job = Job(project_id, name.strip() or "Object", height_m, "" if picture else words.strip(), bytes(picture) or None)
    try:
        return request.app.state.maker.start(job).said()
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/maker/stop")
async def stop_making(request: Request) -> dict[str, Any]:
    await request.app.state.maker.stop()
    return await asyncio.to_thread(_maker_status, request)


@router.get("/maker/picture")
async def maker_picture(request: Request) -> Response:
    """The picture that the object is made from."""
    job = request.app.state.maker.job
    if job is None or job.picture is None:
        raise HTTPException(status_code=404, detail="There is no picture yet.")
    return Response(content=job.picture, media_type=f"image/{(kind_of(job.picture) or 'png').replace('jpg', 'jpeg')}",
                    headers={"Cache-Control": "no-store"})


@router.get("/projects")
async def list_projects(request: Request) -> dict[str, Any]:
    store = request.app.state.store
    return {"projects": store.list_projects()}


@router.post("/projects", status_code=201)
async def create_project(body: CreateProjectRequest, request: Request) -> dict[str, Any]:
    store = request.app.state.store
    return store.create(name=body.name or "Untitled Environment")


@router.get("/projects/{project_id}")
async def get_project(project_id: str, request: Request) -> dict[str, Any]:
    project = request.app.state.store.get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


@router.patch("/projects/{project_id}")
async def rename_project(project_id: str, body: RenameProjectRequest, request: Request) -> dict[str, Any]:
    project = request.app.state.store.rename(project_id, body.name)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


@router.delete("/projects/{project_id}")
async def delete_project(project_id: str, request: Request) -> dict[str, Any]:
    if not request.app.state.store.delete(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"deleted": project_id}


@router.post("/projects/{project_id}/restore")
async def restore_project(project_id: str, request: Request) -> dict[str, Any]:
    """Undo a delete. It works until the app is closed."""
    project = request.app.state.store.restore(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="This world is gone and can't be brought back.")
    return project


@router.post("/projects/{project_id}/duplicate", status_code=201)
async def duplicate_project(project_id: str, request: Request) -> dict[str, Any]:
    project = await asyncio.to_thread(request.app.state.store.duplicate, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


@router.get("/projects/{project_id}/maps")
async def list_maps(project_id: str, request: Request) -> dict[str, Any]:
    """A master and the maps under it, asked from any of them."""
    maps = await asyncio.to_thread(request.app.state.generation.floors.maps, project_id)
    if maps is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return maps


@router.post("/projects/{project_id}/maps", status_code=201)
async def start_map(project_id: str, body: NewFloorRequest, request: Request) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(
            request.app.state.generation.floors.start, project_id, body.how, body.place, body.name, body.world_id)
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.put("/projects/{project_id}/place")
async def move_map(project_id: str, body: PlaceRequest, request: Request) -> dict[str, Any]:
    """Put a map somewhere else on its master. The master changes when it's brought in again."""
    try:
        return await asyncio.to_thread(request.app.state.generation.floors.move, project_id, body)
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/projects/{project_id}/place")
async def leave_master(project_id: str, request: Request) -> dict[str, Any]:
    """Let a map be a world of its own again."""
    try:
        return await asyncio.to_thread(request.app.state.generation.floors.leave, project_id)
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.put("/projects/{project_id}/picture")
async def save_picture(project_id: str, request: Request) -> dict[str, Any]:
    """The studio's own picture of the world, a small JPEG for the home screen."""
    picture = bytearray()
    async for chunk in request.stream():
        picture += chunk
        if len(picture) > MAX_PICTURE_BYTES:
            raise HTTPException(status_code=413, detail="The picture is too large.")
    if not picture.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=415, detail="The picture must be a JPEG.")
    picture_at = await asyncio.to_thread(request.app.state.store.save_picture, project_id, bytes(picture))
    if picture_at is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"picture_at": picture_at}


@router.get("/projects/{project_id}/picture")
async def get_picture(project_id: str, request: Request) -> Response:
    picture = await asyncio.to_thread(request.app.state.store.picture, project_id)
    if picture is None:
        raise HTTPException(status_code=404, detail="This world has no picture yet.")
    return Response(content=picture, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=31536000"})


@router.get("/projects/{project_id}/export")
async def export_project(project_id: str, request: Request) -> Response:
    project = request.app.state.store.get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    filename = "".join(c if c.isalnum() or c in "-_" else "-" for c in project["name"]).strip("-").lower()
    return Response(
        content=json.dumps(project, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename or project_id}.p2w.json"'},
    )


@router.get("/projects/{project_id}/world")
async def save_world_file(project_id: str, request: Request) -> Response:
    """The whole world as one documented file (docs/WORLD_FORMAT.md)."""
    store = request.app.state.store
    project = await asyncio.to_thread(store.get, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    picture = await asyncio.to_thread(store.picture, project_id)
    try:
        floors, kept = request.app.state.generation.floors, _settings(request)
        content = await asyncio.to_thread(
            floor_files.save, store, floors, project, picture, kept.models_dir, kept.sounds_dir, kept.pictures_dir)
    except WorldFileError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    filename = "".join(c if c.isascii() and c.isalnum() or c in "-_" else "-" for c in project["name"])
    return Response(content=content, media_type="application/zip", headers={
        "Content-Disposition": f'attachment; filename="{filename.strip("-").lower() or project_id}.allfloors"'})


@router.post("/worlds", status_code=201)
async def open_world_file(request: Request) -> dict[str, Any]:
    """A new project from a world file, and one for each floor in it. It never replaces one that is there."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail="This world file is too large to open.")
    try:
        kept = _settings(request)
        return await asyncio.to_thread(
            floor_files.open_file, request.app.state.store, bytes(raw), kept.models_dir, kept.sounds_dir,
            kept.pictures_dir)
    except WorldFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/samples/clearing", status_code=201)
async def open_clearing(request: Request) -> dict[str, Any]:
    """A copy of the clearing that ships with the studio, to walk through and to change."""
    store = request.app.state.store

    def make() -> dict[str, Any]:
        world = build_clearing()
        project = store.create(name=world["name"], prompt=world["prompt"])
        made = store.save_generation(project["id"], **world)
        store.keep_beginning(project["id"])
        return made

    return await asyncio.to_thread(make)


@router.post("/projects/{project_id}/export/godot")
async def export_godot_project(project_id: str, request: Request) -> Response:
    """A Godot 4 project around the world the studio sends, so that both hold the same shapes and surfaces."""
    world = bytearray()
    async for chunk in request.stream():
        world += chunk
        if len(world) > MAX_WORLD_BYTES:
            raise HTTPException(status_code=413, detail="The world is too large to export.")
    project = await asyncio.to_thread(request.app.state.store.get, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        content = await asyncio.to_thread(export_godot, project, bytes(world))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(content=content, media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="godot-world.zip"'})


@router.get("/games")
async def kinds_of_games(request: Request) -> dict[str, bool]:
    """What a world can become here. The program for a Windows app comes with the installed studio."""
    return {"browser": True, "windows": await asyncio.to_thread(
        makes_windows_apps, _settings(request).frontend_dist / "game")}


@router.post("/projects/{project_id}/export/game")
async def export_playable_game(project_id: str, body: GameRequest, request: Request) -> Response:
    """The world as a game of its own that plays in a browser, without the studio."""
    store = request.app.state.store
    project = await asyncio.to_thread(store.get, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    picture = await asyncio.to_thread(store.picture, project_id)
    kept = _settings(request)
    options = GameOptions(**body.model_dump(), own_sounds=kept.sounds_dir, own_models=kept.models_dir,
                          own_pictures=kept.pictures_dir)
    player = _settings(request).frontend_dist / "game"
    try:
        content = await asyncio.to_thread(export_game, project, options, player, picture)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except PlayerMissing as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return Response(content=content, media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="game.zip"'})


@router.get("/projects/{project_id}/terrain/export")
async def export_terrain(project_id: str, request: Request) -> Response:
    project = request.app.state.store.get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        content = await asyncio.to_thread(export_terrain_zip, project)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    filename = "".join(
        c if c.isalnum() or c in "-_" else "-" for c in project["name"]
    ).strip("-").lower()
    return Response(
        content=content,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{(filename or project_id)}-terrain.zip"'
        },
    )


def _asset_summary(entry: dict[str, Any]) -> dict[str, Any]:
    return {key: entry[key] for key in ("id", "label", "source", "license", "size", "kind", "category", "recipe")}


@router.get("/starters")
async def list_starters() -> dict[str, Any]:
    """What the Add panel offers in every world, with the recipes their pictures are drawn from."""
    return {"starters": list((await asyncio.to_thread(starters)).values())}


@router.get("/projects/{project_id}/assets")
async def list_assets(project_id: str, request: Request) -> dict[str, Any]:
    project = await asyncio.to_thread(request.app.state.store.get, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"assets": [_asset_summary(entry) for entry in project["asset_library"].values()]}


@router.get("/created")
async def list_created(request: Request) -> dict[str, Any]:
    """What somebody made or brought in, in any world. The newest is first."""
    made = await asyncio.to_thread(request.app.state.store.created)
    return {"created": [_asset_summary(entry) | {key: entry[key] for key in ("person", "prop_kind") if entry.get(key)}
                        for entry in made.values()]}


@router.patch("/created/{made}", status_code=204)
async def name_created(made: str, body: NewName, request: Request) -> None:
    if not await asyncio.to_thread(request.app.state.store.name_created, made, body.name.strip()):
        raise HTTPException(status_code=404, detail="This isn't in your list any more.")


@router.delete("/created/{made}", status_code=204)
async def drop_created(made: str, request: Request) -> None:
    if not await asyncio.to_thread(request.app.state.store.drop_created, made):
        raise HTTPException(status_code=404, detail="This isn't in your list any more.")


@router.post("/projects/{project_id}/assets/import")
async def import_asset(project_id: str, body: ImportAssetRequest, request: Request) -> dict[str, Any]:
    try:
        entry = await asyncio.to_thread(import_obj, body.name.strip(), body.license.strip(), body.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not entry["label"] or not entry["license"]:
        raise HTTPException(status_code=422, detail="A name and license are required.")
    project = await asyncio.to_thread(request.app.state.store.save_asset, project_id, entry)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return _asset_summary(project["asset_library"][entry["id"]])


@router.get("/spells")
async def kept_spells(request: Request) -> dict[str, Any]:
    """The spells that were kept for any world."""
    return {"spells": await asyncio.to_thread(request.app.state.store.kept_spells)}


@router.post("/spells", status_code=201)
async def keep_spell(body: Spell, request: Request) -> dict[str, Any]:
    kept = await asyncio.to_thread(request.app.state.store.keep_spell, to_keep(body), MOST_KEPT)
    if kept is None:
        raise HTTPException(status_code=409, detail=f"You have {MOST_KEPT} spells of your own. Remove one first.")
    return kept


@router.delete("/spells/{kept}", status_code=204)
async def drop_spell(kept: str, request: Request) -> None:
    if not await asyncio.to_thread(request.app.state.store.drop_spell, kept):
        raise HTTPException(status_code=404, detail="This spell is gone already.")


@router.post("/sounds", status_code=201)
async def keep_sound(request: Request) -> dict[str, str]:
    """A sound file from this PC, for any world that names it afterwards."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > own_sounds.MAX_BYTES:
            raise HTTPException(status_code=413, detail=own_sounds.TOO_LARGE)
    try:
        return {"file": await asyncio.to_thread(own_sounds.keep, _settings(request).sounds_dir, bytes(raw))}
    except ValueError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc


@router.get("/sounds/{name}")
async def own_sound(name: str, request: Request) -> FileResponse:
    """A sound that somebody brought. Its name says what is in it, so it never changes."""
    path = own_sounds.path_of(_settings(request).sounds_dir, name)
    if path is None or not await asyncio.to_thread(path.is_file):
        raise HTTPException(status_code=404, detail="This sound is gone.")
    return FileResponse(path, media_type=own_sounds.MEDIA[path.suffix[1:]],
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.post("/pictures", status_code=201)
async def keep_picture(request: Request) -> dict[str, str]:
    """A picture of a surface from this PC, for any world that names it afterwards."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > own_pictures.MAX_BYTES:
            raise HTTPException(status_code=413, detail=own_pictures.TOO_LARGE)
    try:
        return {"file": await asyncio.to_thread(own_pictures.keep, _settings(request).pictures_dir, bytes(raw))}
    except ValueError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc


@router.get("/pictures/{name}")
async def own_picture(name: str, request: Request) -> FileResponse:
    """A picture of a surface. Its name says what is in it, so it never changes."""
    path = own_pictures.path_of(_settings(request).pictures_dir, name)
    if path is None or not await asyncio.to_thread(path.is_file):
        raise HTTPException(status_code=404, detail="This picture is gone.")
    return FileResponse(path, media_type=own_pictures.MEDIA[path.suffix[1:]],
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


async def _model_file(request: Request) -> bytes:
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > own_models.MAX_BYTES:
            raise HTTPException(status_code=413, detail=own_models.TOO_LARGE)
    return bytes(raw)


@router.post("/projects/{project_id}/assets/model")
async def import_model(
    project_id: str,
    request: Request,
    name: Annotated[str, Query(min_length=1, max_length=80)],
    license: Annotated[str, Query(min_length=1, max_length=100)],
    height_m: Annotated[float | None, Query(gt=0, le=own_models.MAX_SIZE_M, allow_inf_nan=False)] = None,
) -> dict[str, Any]:
    """A GLB file with its own pictures, for this project's library."""
    content = await _model_file(request)
    folder, label, rights = _settings(request).models_dir, name.strip(), license.strip()
    if not label or not rights:
        raise HTTPException(status_code=422, detail="A name and license are required.")

    def take() -> dict[str, Any]:
        size, triangles = own_models.inspect(content)
        entry = own_models.model_entry(own_models.name_of(content), label, rights, size, triangles, height_m=height_m)
        own_models.keep(folder, content)
        return entry

    try:
        entry = await asyncio.to_thread(take)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    project = await asyncio.to_thread(request.app.state.store.save_asset, project_id, entry)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return _asset_summary(project["asset_library"][entry["id"]])


@router.post("/projects/{project_id}/objects/{object_id}/model")
async def bring_back_model(
    project_id: str, object_id: str, request: Request, every: Annotated[bool, Query()] = False,
    exact: Annotated[bool, Query()] = False,
    message: Annotated[str | None, Query(min_length=1, max_length=1200)] = None,
    reply: Annotated[str | None, Query(min_length=1, max_length=400)] = None,
    version: Annotated[str | None, Query(min_length=1, max_length=80)] = None,
    program: Annotated[str, Query(max_length=60)] = "",
) -> dict[str, Any]:
    """A changed version of an object's model, in its place. With `every`, all copies of a brought model change.
    `version` names it, and then the model that stood there stays among the object's versions.
    `exact` is for a file that the studio saved itself, at the object's real size. A chat message that asked for
    the change comes with its answer, and both are kept with the rest of the chat."""
    raw = await _model_file(request)
    project = await asyncio.to_thread(request.app.state.store.get, project_id)
    things = ((project or {}).get("preview") or {}).get("objects") or []
    thing = next((item for item in things if item["id"] == object_id), None)
    if thing is None:
        raise HTTPException(status_code=404, detail="This object is no longer in the world.")
    model = own_models.model_of(thing) if every else None
    ids = [item["id"] for item in things if model and own_models.model_of(item) == model] or [object_id]
    try:
        entry, place = await asyncio.to_thread(own_models.changed, _settings(request).models_dir, raw, thing, exact)
        await asyncio.to_thread(request.app.state.store.save_asset, project_id, entry)
        batch = SceneEditBatch.model_validate({"commands": [
            {"type": "replace_model", "object_ids": ids, "asset_id": entry["id"], **place,
             "version": {"name": version, "program": program} if version else None}]})
        said = (message, reply) if message and reply else None
        return await request.app.state.generation.apply_edits(project_id, batch, said)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/models/{name}.glb")
async def own_model(name: str, request: Request) -> FileResponse:
    """A model that somebody brought. Its name says what is in it, so it never changes."""
    path = own_models.path_of(_settings(request).models_dir, name)
    if path is None or not await asyncio.to_thread(path.is_file):
        raise HTTPException(status_code=404, detail="This model is gone.")
    return FileResponse(path, media_type="model/gltf-binary",
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.post("/pictures/read")
async def read_picture(body: PictureRequest, request: Request) -> dict[str, Any]:
    """Say what a photo or a sketch shows, in words that can make a world. The picture isn't kept."""
    try:
        grid = Grid.read(body.width, body.height, body.pixels)
        return await request.app.state.generation.read_picture(body.picture, grid)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/further", status_code=201)
async def send_further(body: handover.NewHandover, request: Request) -> dict[str, Any]:
    """Makes a folder on this PC for something that goes to another program."""
    root = _settings(request).further_dir
    try:
        made = await asyncio.to_thread(handover.start, root, body)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await asyncio.to_thread(handover.look, root, made.id)


@router.put("/further/{place}/{name}", status_code=204)
async def put_further(place: str, name: str, request: Request) -> None:
    """One of the files that were announced."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MOST_SENT:
            raise HTTPException(status_code=413, detail="This is too long to go out. Choose a shorter part of it.")
    try:
        await asyncio.to_thread(handover.put, _settings(request).further_dir, place, name, bytes(raw))
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/projects/{project_id}/further")
async def sent_further(project_id: str, request: Request) -> dict[str, Any]:
    """What went out from a world, with what changed in each folder since."""
    return {"sent": await asyncio.to_thread(handover.of_project, _settings(request).further_dir, project_id)}


@router.get("/further/{place}")
async def look_further(place: str, request: Request) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(handover.look, _settings(request).further_dir, place)
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc


@router.get("/further/{place}/{name}")
async def fetch_further(place: str, name: str, request: Request) -> Response:
    """A file that came back."""
    try:
        raw = await asyncio.to_thread(handover.content, _settings(request).further_dir, place, name)
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc
    except ValueError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    return Response(raw, media_type="application/octet-stream",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.post("/further/{place}/show")
async def show_further(place: str, request: Request) -> dict[str, bool]:
    """Opens the folder in the file window of this PC."""
    try:
        return {"shown": await asyncio.to_thread(handover.show, _settings(request).further_dir, place)}
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc


@router.get("/programs")
async def programs_here() -> dict[str, list[str]]:
    """Which of the suggested programs are on this PC."""
    return {"installed": await asyncio.to_thread(programs.installed)}


@router.post("/further/{place}/start/{program}")
async def start_program(place: str, program: str, request: Request) -> dict[str, bool]:
    """Opens what went out in a program of the studio's own list."""
    try:
        root = _settings(request).further_dir
        return {"started": await asyncio.to_thread(handover.start_in, root, place, program)}
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc


@router.delete("/further/{place}", status_code=204)
async def end_further(place: str, request: Request) -> None:
    """Throws the folder away once its files are back, or when nobody wants them."""
    try:
        await asyncio.to_thread(handover.end, _settings(request).further_dir, place)
    except handover.Gone as exc:
        raise HTTPException(status_code=404, detail=NO_FOLDER) from exc


@router.post("/projects/{project_id}/blueprint")
async def generate_blueprint(project_id: str, body: GenerateRequest, request: Request) -> dict[str, Any]:
    store = request.app.state.store
    if store.get(project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    service = request.app.state.generation
    try:
        return await service.with_its_spell(await service.generate(project_id, body.prompt), body.prompt)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except GenerationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/projects/{project_id}/blueprint/stream")
async def generate_blueprint_stream(project_id: str, body: GenerateRequest, request: Request):
    store = request.app.state.store
    if store.get(project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    service = request.app.state.generation

    async def make(emit: EventEmitter) -> dict[str, Any]:
        return await service.with_its_spell(await service.generate(project_id, body.prompt, emit), body.prompt, emit)

    return _made_step_by_step(request, make)


@router.post("/worlds/together/stream")
async def put_worlds_together(body: TogetherRequest, request: Request):
    """A master from words with saved worlds joined in it, with the same steps as for a new world."""
    return _made_step_by_step(request, lambda emit: request.app.state.generation.together(body, emit))


def _made_step_by_step(
    request: Request, work: Callable[[EventEmitter], Awaitable[dict[str, Any]]]
) -> StreamingResponse:
    """Tell the studio each step of making a world, and stop the work when nobody listens any more."""
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    async def emit(event: dict[str, Any]) -> None:
        await queue.put(event)

    async def runner() -> None:
        try:
            project = await work(emit)
            await queue.put({"event": "result", "project": project})
        except (GenerationError, SceneEditError) as exc:
            await queue.put({"event": "error", "message": str(exc)})
        except Exception:  # noqa: BLE001 - never leak a stack trace to the UI
            log.exception("Generation failed")
            await queue.put(
                {
                    "event": "error",
                    "message": "Something went wrong while making the world. Your words are still here, so try again.",
                }
            )

    task = asyncio.create_task(runner())

    async def stream():
        try:
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    if await request.is_disconnected():
                        break
                    yield ": keep-alive\n\n"
                    continue
                yield f"event: {event['event']}\ndata: {json.dumps(event)}\n\n"
                if event["event"] in ("result", "error"):
                    break
        finally:
            if not task.done():
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.post("/projects/{project_id}/rebuild")
async def rebuild_project(project_id: str, request: Request) -> dict[str, Any]:
    store = request.app.state.store
    if store.get(project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        return await request.app.state.generation.rebuild(project_id)
    except GenerationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/projects/{project_id}/edits")
async def edit_project(
    project_id: str, body: SceneEditBatch, request: Request
) -> dict[str, Any]:
    try:
        return await request.app.state.generation.apply_edits(project_id, body)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/projects/{project_id}/edits/history/{cursor}")
async def restore_edit_history(project_id: str, cursor: int, request: Request) -> dict[str, Any]:
    try:
        return await request.app.state.generation.set_edit_cursor(project_id, cursor)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/projects/{project_id}/chat/edits")
async def interpret_chat_edit(
    project_id: str, body: ChatEditRequest, request: Request
) -> dict[str, Any]:
    try:
        return await request.app.state.generation.chat_edit(
            project_id,
            body.message,
            selected_object_id=body.selected_object_id,
            looking_at=body.looking_at,
            play_from=body.play_from,
            looking_from=body.looking_from,
        )
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail="Project not found.") from exc
    except SceneEditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except GenerationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class MoreDesigns(BaseModel):
    model_config = ConfigDict(extra="forbid")

    like: str | None = Field(default=None, max_length=40)
    answer: str | None = Field(default=None, max_length=40)


class PickDesign(BaseModel):
    model_config = ConfigDict(extra="forbid")

    design: str = Field(max_length=40)
    looking_at: tuple[Coordinate, Coordinate] | None = None
    # Where somebody clicked for it to stand, as x and z, and the way it faces in radians.
    at: tuple[Coordinate, Coordinate] | None = None
    turn: float = Field(default=0.0, ge=-7, le=7, allow_inf_nan=False)
    # Where Play begins and the way the player looks there. Only a spell asks for it: its enemy stands ahead of that.
    play_from: tuple[Coordinate, Coordinate, Coordinate] | None = None


@router.post("/projects/{project_id}/designs/{turn_id}/more")
async def more_designs(project_id: str, turn_id: str, body: MoreDesigns, request: Request) -> dict[str, Any]:
    """Another round of designs: like one of them, as the answer says, or just others."""
    try:
        return await request.app.state.generation.more_designs(project_id, turn_id, body.like, body.answer)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except NoDesign as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/projects/{project_id}/designs/{turn_id}/pick")
async def pick_design(project_id: str, turn_id: str, body: PickDesign, request: Request) -> dict[str, Any]:
    """Puts one design in the world. The others stay with the message they were made for."""
    try:
        return await request.app.state.generation.pick_design(
            project_id, turn_id, body.design, body.looking_at, body.at, body.turn, body.play_from)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (NoDesign, SceneEditError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/projects/{project_id}/designs/{turn_id}/keep", status_code=204)
async def keep_design(project_id: str, turn_id: str, body: PickDesign, request: Request) -> None:
    """Puts one design into Created, for any world, without placing it."""
    try:
        await request.app.state.generation.keep_design(project_id, turn_id, body.design)
    except ProjectNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except NoDesign as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/projects/{project_id}/chat/stream")
async def stream_chat_edit(project_id: str, body: ChatEditRequest, request: Request):
    store = request.app.state.store
    if store.get(project_id) is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    async def emit(event: dict[str, Any]) -> None:
        await queue.put(event)

    async def runner() -> None:
        try:
            service = request.app.state.generation
            project = await asyncio.to_thread(store.get, project_id)
            if project is not None and not project.get("preview"):
                if len(body.message) < 8:
                    raise GenerationError("Say a little more about the world, in at least a few words.")
                generated = await service.generate(project_id, body.message, emit)
                await service.with_its_spell(generated, body.message, emit)
                count = generated["preview"]["stats"]["object_count"]
                reply = f"Made your world, with {count} things in it."
                saved = await asyncio.to_thread(store.append_chat, project_id, {
                    "message": body.message, "reply": reply, "changes": [], "engine": generated.get("engine"),
                })
                result = {"project": saved, "reply": reply, "changes": [], "engine": generated.get("engine")}
            else:
                result = await service.chat_edit(
                    project_id, body.message, selected_object_id=body.selected_object_id,
                    looking_at=body.looking_at, play_from=body.play_from, looking_from=body.looking_from,
                    emit=emit,
                )
            await emit({"event": "result", **result})
        except (GenerationError, SceneEditError) as exc:
            project = await asyncio.to_thread(store.append_chat, project_id, {
                "message": body.message, "reply": str(exc), "changes": [], "error": True,
            })
            await emit({"event": "error", "message": str(exc), "project": project})
        except Exception:  # noqa: BLE001
            log.exception("Scene chat failed")
            message = "Something went wrong, so nothing changed. Try again, or say it another way."
            await emit({"event": "error", "message": message})

    task = asyncio.create_task(runner())

    async def stream():
        try:
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    if await request.is_disconnected():
                        break
                    yield ": keep-alive\n\n"
                    continue
                yield f"event: {event['event']}\ndata: {json.dumps(event)}\n\n"
                if event["event"] in ("result", "error"):
                    break
        finally:
            if not task.done():
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

    return StreamingResponse(stream(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no",
    })
