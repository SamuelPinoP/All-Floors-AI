"""Service layer: prompt -> validated blueprint -> plan -> preview -> project."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import random
import re
import time
import uuid
from dataclasses import asdict, replace
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Sequence

from pydantic import ValidationError

from app.clearing import clearing_as_it_began, is_clearing
from app.config import Settings
from app.engines import people
from app.engines.blockout import build_preview, relit
from app.llm.client import LocalModelManager, ModelError, ModelOutOfRoom, ModelUnavailable
from app.llm.edit_prompts import (
    EDIT_RESPONSE_SCHEMA,
    compact_scene_summary,
    edit_messages,
    normalize_chat_proposal,
    room_left,
)
from app.llm.prompts import messages_for, repair_messages
from app.llm.room import ANSWER
from app.orchestrator import signals
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.planner import build_plan, execute_plan
from app.orchestrator.request import trees_after
from app.orchestrator.validation import validate_blueprint
from app.schemas import EngineInfo, EnvironmentBlueprint, ValidationCheck, ValidationReport
from app.services import (
    bridge_chat,
    created,
    designs,
    enemy_designs,
    floors_chat,
    further_chat,
    grass_chat,
    block_chat,
    houses,
    more_designs,
    oceans,
    people_chat,
    quick_chat,
    spell_chat,
    spell_designs,
    wall_chat,
    water_chat,
    whereabouts,
    wishes,
)
from app.services.chat_edit_fallback import deterministic_edit, sound_edit
from app.services.creature_edits import creature_changes, is_creature
from app.services.creature_words import nobody_like
from app.services.floors import (
    CUT,
    SMALLEST_M,
    Floors,
    PlaceRequest,
    TogetherRequest,
    brought,
    place_of,
    replay,
    with_ground,
)
from app.services.picture_prompt import SEEN_SCHEMA, Grid, look_messages, seen_by_colours, seen_by_model
from app.services.placing import Asked, along_a_road, settle
from app.services.replies import TOO_MUCH, describe, links_in, nothing_changed, plural
from app.services.scene_edits import (
    AddAssetInstance,
    AddObject,
    AddPerson,
    DirectPerson,
    MAX_PERSISTED_OBJECT_EDITS,
    AddSoundFile,
    AddSoundVersion,
    ApplyAtmospherePreset,
    BringFloor,
    ChatEditProposal,
    DuplicateObject,
    RemoveSoundFile,
    RemoveSoundVersion,
    ReplaceModel,
    RemoveSpell,
    RemoveWater,
    SceneEditBatch,
    SceneEditError,
    SaveAtmospherePreset,
    SetTerrain,
    SetGrass,
    SetSwimming,
    SetTerrainMaterial,
    SetViews,
    SetAtmosphere,
    SetLighting,
    SetSpell,
    SetMusic,
    SetOcean,
    SetSound,
    SetWind,
    TakeOutFloor,
    UpsertWater,
    UseSoundVersion,
    apply_blueprint_settings,
    apply_object_commands,
    normalize_edit_units,
    object_delta,
    restore_object_deltas,
)
from app.services.starters import starters
from app.store import Store
from app.world_file import OPENED

log = logging.getLogger("prompt2world.generation")
# What the chat makes designs of from its words, by rules.
BUILT = {"house": houses, "block": block_chat, "wall": wall_chat, "bridge": bridge_chat}
# What has a place in the world, so the next design can take it.
PLACED = {**BUILT, "enemy": enemy_designs, "more": more_designs}

EventEmitter = Callable[[dict[str, Any]], Awaitable[None]]


class GenerationError(RuntimeError):
    """A user-facing generation failure."""


class ProjectNotFound(GenerationError):
    pass


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("the response did not contain a JSON object")
    try:
        data = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise ValueError(f"invalid JSON ({exc.msg} at character {exc.pos})") from exc
    if not isinstance(data, dict):
        raise ValueError("the JSON root was not an object")
    return data


def _validation_messages(exc: ValidationError) -> list[str]:
    messages = []
    for error in exc.errors()[:8]:
        location = ".".join(str(part) for part in error.get("loc", ())) or "root"
        messages.append(f"{location}: {error.get('msg', 'invalid value')}")
    return messages


def _validate(
    raw: Any, prompt: str, story_height_m: float = 3.0
) -> tuple[EnvironmentBlueprint, list[str]]:
    normalized, repairs = normalize_blueprint(
        raw, prompt, story_height_m=story_height_m
    )
    if not normalized:
        raise ValueError("; ".join(repairs) or "empty blueprint")
    blueprint = EnvironmentBlueprint.model_validate(normalized)
    return blueprint, repairs


PROP_NAMES = {
    "streetlight": "streetlights",
    "vehicle": "vehicles",
    "neon_sign": "neon signs",
    "vending_machine": "vending machines",
    "bench": "benches",
}


def _prop_checks(blueprint: EnvironmentBlueprint, preview: dict[str, Any]) -> list[ValidationCheck]:
    """Name the roads and the kinds of requested props that weren't placed, and why (#55).

    The prop total below says how many props are missing; these checks say which ones.
    """
    checks: list[ValidationCheck] = []
    stats = preview.get("stats", {})
    roads_laid = int(stats.get("road_count", 0) or 0)
    if blueprint.roads.network != "none" and blueprint.roads.main_roads > 0 and roads_laid == 0:
        checks.append(ValidationCheck(
            id="placement_roads",
            label="Road placement",
            status="warn",
            detail="No road could be laid on dry land, so nothing that lines a road was placed.",
        ))
    requested: dict[str, int] = {}
    for spec in blueprint.props:
        requested[spec.kind] = requested.get(spec.kind, 0) + spec.count
    placed: dict[str, int] = {}
    for obj in preview.get("objects", []):
        # Generic props keep their requested kind in prop_kind; their kind is a primitive.
        kind = obj.get("prop_kind") or obj.get("kind", "")
        placed[kind] = placed.get(kind, 0) + 1
    budget_full = int(stats.get("truncated_objects", 0) or 0) > 0
    for kind, count in requested.items():
        if count <= 0:
            continue
        got = placed.get(kind, 0)
        if got >= count:
            continue
        name = PROP_NAMES.get(kind, kind.replace("_", " "))
        if kind in ("streetlight", "vehicle") and roads_laid == 0:
            reason = " They line roads, and no road was laid on dry land."
        elif budget_full:
            reason = f" The scene reached its object budget of {stats.get('object_budget', 'its')} objects."
        else:
            reason = " Water, slopes or spacing rejected the other spots."
        checks.append(ValidationCheck(
            id=f"placement_{kind}",
            label=f"{name[:1].upper()}{name[1:]} placement",
            status="warn",
            detail=f"{got} of {count} {name} placed.{reason}",
        ))
    return checks


def add_placement_checks(
    report: ValidationReport, blueprint: EnvironmentBlueprint, preview: dict[str, Any]
) -> ValidationReport:
    """Report what the engines actually placed, not only what was requested."""
    counts = preview.get("stats", {}).get("by_category", {})
    if blueprint.buildings.count > 0:
        placed = int(counts.get("Buildings", 0))
        report.checks.append(
            ValidationCheck(
                id="placement_buildings",
                label="Building placement",
                status="pass" if placed >= blueprint.buildings.count else "warn",
                detail=(
                    f"{placed} of {blueprint.buildings.count} buildings placed on buildable land."
                    + (
                        " Steep slopes, water or road clearances rejected the other sites."
                        if placed < blueprint.buildings.count
                        else ""
                    )
                ),
            )
        )
    report.checks.extend(_prop_checks(blueprint, preview))
    steep = sum(
        1
        for obj in preview.get("objects", [])
        if obj.get("kind") == "building"
        and (obj.get("steep_site") or "steep site" in (obj.get("detail") or ""))
    )
    if steep:
        noun = "building sits" if steep == 1 else "buildings sit"
        report.checks.append(
            ValidationCheck(
                id="placement_steep",
                label="Steep building sites",
                status="warn",
                detail=(
                    f"{steep} {noun} on slopes above 0.60. Their bases extend to the "
                    "lowest corner; pad flattening is future terrain work."
                ),
            )
        )
    requested_props = sum(prop.count for prop in blueprint.props)
    if requested_props > 0:
        placed_props = int(counts.get("Props", 0)) + int(counts.get("Vehicles", 0))
        report.checks.append(
            ValidationCheck(
                id="placement_props",
                label="Prop placement",
                status="pass" if placed_props >= requested_props else "warn",
                detail=(
                    f"{placed_props} of {requested_props} props placed."
                    + (
                        " Road access or the preview object budget limited placement."
                        if placed_props < requested_props
                        else ""
                    )
                ),
            )
        )
    if blueprint.people.count > 0:
        here = int(counts.get("People", 0))
        report.checks.append(
            ValidationCheck(
                id="placement_people",
                label="People",
                status="pass" if here >= blueprint.people.count else "warn",
                detail=f"{here} of {blueprint.people.count} people found a place to stand.",
            )
        )
    terrain = preview.get("terrain") or {}
    if terrain.get("engine"):
        erosion = terrain.get("erosion") or {}
        hydrology = terrain.get("hydrology") or {}
        report.checks.append(
            ValidationCheck(
                id="terrain_output",
                label="Terrain output",
                status="pass",
                detail=(
                    f"{terrain.get('resolution')}² grid · {preview['stats'].get('terrain_triangles', 0):,} triangles · "
                    f"{erosion.get('hydraulic_droplets', 0):,} erosion droplets · "
                    f"{hydrology.get('river_count', 0)} rivers · "
                    f"{terrain.get('hydrology', {}).get('method', 'D8 flow')}."
                ),
            )
        )

    objects = preview.get("objects") or []
    # People are modelled by the studio, from how each one looks.
    objects = [obj for obj in objects if obj.get("kind") != "person"]
    asset_objects = [obj for obj in objects if obj.get("asset")]
    if objects:
        archetypes = {obj["asset"].get("archetype") for obj in asset_objects}
        triangles = sum(int(obj["asset"].get("triangles", 0)) for obj in asset_objects)
        report.checks.append(
            ValidationCheck(
                id="assets_detailed",
                label="Detailed asset meshes",
                status="pass" if len(asset_objects) == len(objects) else "warn",
                detail=(
                    f"{len(asset_objects)} of {len(objects)} objects carry M3 procedural recipes · "
                    f"{len(archetypes)} archetypes · {triangles:,} triangles · "
                    "OBJ export per object."
                ),
            )
        )

    if blueprint.vegetation.count > 0:
        placed_trees = int(counts.get("Vegetation", 0))
        report.checks.append(
            ValidationCheck(
                id="placement_vegetation",
                label="Vegetation placement",
                status="pass" if placed_trees >= blueprint.vegetation.count else "warn",
                detail=(
                    f"{placed_trees} of {blueprint.vegetation.count} trees placed."
                    + (
                        " Water, roads, buildings or the object budget reduced the count."
                        if placed_trees < blueprint.vegetation.count
                        else ""
                    )
                ),
            )
        )
    return report


class GenerationService:
    def __init__(self, settings: Settings, store: Store, manager: LocalModelManager):
        self.settings = settings
        self.store = store
        self.manager = manager
        self.lock = asyncio.Lock()
        self.floors = Floors(store)

    async def _model_call(
        self,
        prompt: str,
        seed: int,
        errors: list[str] | None,
        progress: Callable[[str], Awaitable[None]] | None,
    ) -> tuple[dict[str, Any] | None, EngineInfo, str | None]:
        """Try the local model. Return (blueprint dict, engine info, failure reason)."""
        if not prompt.strip():
            return None, self._heuristic_engine("Empty prompt."), "Empty prompt."
        try:
            status = await self.manager.ensure_ready(progress)
            if progress:
                await progress(
                    f"{status.model or 'Local model'} is ready. Planning the environment…"
                )
            result = await self.manager.complete(
                repair_messages(prompt, errors) if errors else messages_for(prompt),
                seed=seed,
                max_tokens=2000,
            )
            raw = _extract_json(result["text"])
            if errors and "blueprint" in raw and isinstance(raw["blueprint"], dict):
                raw = raw["blueprint"]
            engine = EngineInfo(
                kind="llm",
                ai=True,
                name="Qwen3-VL 8B Instruct · Q4_K_M",
                provider="llama.cpp",
                model_file=self.settings.model_path.name,
                duration_ms=result["duration_ms"],
                load_ms=status.load_ms,
                prompt_tokens=result.get("prompt_tokens"),
                completion_tokens=result.get("completion_tokens"),
                tokens_per_second=result.get("tokens_per_second"),
                attempts=2 if errors else 1,
            )
            return raw, engine, None
        except (ModelUnavailable, ModelError, ValueError, KeyError) as exc:
            reason = str(exc)
            log.warning("Local model unavailable, using deterministic planner: %s", reason)
            return None, self._heuristic_engine(reason), reason

    def _heuristic_engine(self, reason: str) -> EngineInfo:
        return EngineInfo(
            kind="heuristic",
            ai=False,
            name="Deterministic signal planner",
            provider="built-in",
            fallback_reason=reason,
        )

    async def read_picture(self, picture: str, grid: Grid) -> dict[str, Any]:
        """Say what a picture shows, in words that can make a world. Nothing is saved."""
        async with self.lock:
            reason = "The local model isn't installed."
            if self.settings.model_configured:
                try:
                    status = await self.manager.ensure_sight()
                    result = await self.manager.complete(look_messages(picture), max_tokens=600,
                                                         response_schema=SEEN_SCHEMA)
                    seen = seen_by_model(result["text"])
                    return {**seen.model_dump(), "engine": EngineInfo(
                        kind="llm", ai=True, name="Qwen3-VL 8B Instruct · Q4_K_M", provider="llama.cpp",
                        model_file=self.settings.model_path.name, duration_ms=result["duration_ms"],
                        load_ms=status.load_ms, prompt_tokens=result.get("prompt_tokens"),
                        completion_tokens=result.get("completion_tokens"),
                        tokens_per_second=result.get("tokens_per_second"), attempts=1).model_dump()}
                except (ModelUnavailable, ModelError, ValueError, KeyError) as exc:
                    reason = str(exc)
                    log.warning("Local model couldn't look at a picture, reading its colours: %s", reason)
            seen = await asyncio.to_thread(seen_by_colours, grid)
            engine = EngineInfo(kind="heuristic", ai=False, name="Colours of the picture", provider="built-in",
                                fallback_reason=reason)
            return {**seen.model_dump(), "engine": engine.model_dump()}

    async def generate(
        self, project_id: str, prompt: str, emit: EventEmitter | None = None, size_m: float | None = None
    ) -> dict[str, Any]:
        """Make a world from words. `size_m` is the size it has to be, whatever the words say."""
        project = self.store.get(project_id)
        if project is None:
            raise ProjectNotFound("Project not found.")
        prompt = prompt.strip()
        if len(prompt) < 8:
            raise GenerationError("Say a little more about the world, in at least a few words.")
        if len(prompt) > 2000:
            raise GenerationError("Keep the prompt under 2000 characters.")
        seed = signals.seed_from_prompt(prompt)

        async def send(event: dict[str, Any]) -> None:
            if emit is not None:
                await emit(event)

        async def stage(stage_id: str, status: str, message: str, **extra: Any) -> None:
            await send(
                {
                    "event": "stage",
                    "stage": stage_id,
                    "status": status,
                    "message": message,
                    "ts": time.time(),
                    **extra,
                }
            )

        async def progress(message: str) -> None:
            await stage("model", "running", message)

        async with self.lock:
            await stage("parse", "running", "Reading the environment request…")
            await stage("parse", "done", f"Prompt accepted · {len(prompt)} characters.", duration_ms=0)

            await stage("model", "running", "Checking the local model runtime…")
            model_status = await self.manager.probe()
            if model_status.state == "ready":
                await stage(
                    "model",
                    "done",
                    f"{model_status.model or 'Local model'} is already in VRAM.",
                    duration_ms=0,
                )
            elif model_status.configured:
                await stage("model", "running", "Local model found. Loading weights…")
            else:
                await stage("model", "warning", model_status.message)

            engine = self._heuristic_engine("Local AI model not used.")
            repairs: list[str] = []
            fallback_reason: str | None = None
            inference_started = time.perf_counter()

            if self.settings.model_configured:
                raw_model, engine, fallback_reason = await self._model_call(
                    prompt, seed, None, progress
                )
            else:
                raw_model = None

            inference_ms = int((time.perf_counter() - inference_started) * 1000)
            if raw_model is not None:
                await stage(
                    "model",
                    "done",
                    f"{engine.name} finished inference in {engine.duration_ms or inference_ms} ms.",
                    duration_ms=engine.duration_ms or inference_ms,
                )
            else:
                await stage(
                    "model",
                    "warning",
                    fallback_reason or "Local model unavailable; using the deterministic planner.",
                )
            blueprint: EnvironmentBlueprint | None = None
            if raw_model is not None:
                await stage("validate", "running", "Validating the blueprint against the schema…")
                try:
                    blueprint, repairs = _validate(
                        raw_model, prompt, self.settings.story_height_m
                    )
                except (ValueError, ValidationError) as first_error:
                    problems = (
                        _validation_messages(first_error)
                        if isinstance(first_error, ValidationError)
                        else [str(first_error)]
                    )
                    await stage(
                        "validate",
                        "warning",
                        "First blueprint failed validation. Requesting one repair…",
                    )
                    try:
                        raw_retry, retry_engine, retry_reason = await self._model_call(
                            prompt, seed, problems, progress
                        )
                        if raw_retry is None:
                            raise ValueError(retry_reason or "model retry failed")
                        blueprint, repairs = _validate(
                            raw_retry, prompt, self.settings.story_height_m
                        )
                        retry_engine.attempts = 2
                        engine = retry_engine
                        await stage(
                            "model",
                            "done",
                            f"Repair inference finished in {retry_engine.duration_ms or 0} ms.",
                            duration_ms=retry_engine.duration_ms or 0,
                        )
                        await stage("validate", "done", "Repaired blueprint is valid.", duration_ms=0)
                    except (ValueError, ValidationError, ModelError) as second_error:
                        problems = (
                            _validation_messages(second_error)
                            if isinstance(second_error, ValidationError)
                            else [str(second_error)]
                        )
                        fallback_reason = (
                            "The local model returned an invalid blueprint twice: "
                            + "; ".join(problems[:3])
                        )
                        engine = self._heuristic_engine(fallback_reason)
                        raw_model = None
                        await stage("validate", "warning", fallback_reason)

            if blueprint is None:
                if not self.settings.allow_heuristic_fallback:
                    raise GenerationError(
                        "The local AI isn't available, so no world was made. "
                        + (fallback_reason or "Start the local model and try again.")
                    )
                blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))
                repairs = [fallback_reason or "Deterministic planner used."]
                if engine.kind != "heuristic":
                    engine = self._heuristic_engine(fallback_reason or "Deterministic planner used.")
                await stage(
                    "inference",
                    "warning",
                    "Using the deterministic planner. This output is NOT AI-generated.",
                )
            else:
                token_note = (
                    f" · {engine.completion_tokens} output tokens"
                    if engine.completion_tokens
                    else ""
                )
                await stage(
                    "inference",
                    "done",
                    f"Blueprint received from {engine.name}{token_note}.",
                    duration_ms=engine.duration_ms or inference_ms,
                )
                await stage("validate", "done", "Blueprint schema and ranges are valid.", duration_ms=0)

            if engine.kind == "heuristic" and engine.fallback_reason is None:
                engine.fallback_reason = fallback_reason

            # A map under another world is as large as its place there.
            forced = project["place"]["size_m"] if project.get("place") else size_m
            if forced:
                trees = trees_after(blueprint.vegetation.count, prompt, blueprint.terrain.size_m, forced)
                blueprint.terrain.size_m, blueprint.vegetation.count = forced, trees
            await stage("validation", "running", "Running semantic checks…")
            report = validate_blueprint(blueprint, repairs)
            await stage(
                "validation",
                "done" if report.ok else "warning",
                f"{sum(1 for c in report.checks if c.status == 'pass')} passed · "
                f"{sum(1 for c in report.checks if c.status == 'warn')} warnings · "
                f"{len(report.errors)} errors.",
                duration_ms=0,
            )

            await stage("planning", "running", "Building the registered task plan…")
            plan = build_plan(blueprint)
            await stage(
                "planning",
                "done",
                f"{plan['summary']['implemented']} executable tasks · "
                f"{plan['summary']['deferred']} reserved for later milestones.",
                duration_ms=0,
            )

            await stage("build", "running", "Building terrain, water, detailed assets and lighting…")
            preview = await asyncio.to_thread(build_preview, blueprint)
            await stage(
                "build",
                "done",
                f"{preview['stats']['object_count']} objects · "
                f"terrain {preview['terrain']['resolution']}² · {preview['total_ms']} ms.",
                duration_ms=preview["total_ms"],
            )

            plan = execute_plan(plan, preview)
            report = add_placement_checks(report, blueprint, preview)
            await stage("save", "running", "Saving the project…")
            project = self.store.save_generation(
                project_id,
                name=blueprint.name,
                prompt=prompt,
                blueprint=blueprint.model_dump(),
                plan=plan,
                preview=preview,
                validation=report.model_dump(),
                engine=engine.model_dump(),
                scene_edits=[],
            )
            await stage("save", "done", "Project saved locally in SQLite.", duration_ms=0)

            return project

    @staticmethod
    def _from_a_file(project: dict[str, Any]) -> bool:
        """Whether the world's land was not made from its plan, so it can't be made from it again either."""
        return (project.get("engine") or {}).get("provider") in (OPENED, CUT)

    async def _first_scene(self, project: dict[str, Any], blueprint: EnvironmentBlueprint) -> dict[str, Any]:
        """The world before anyone changed it: made from its plan, in its file, or laid out by hand."""
        if is_clearing(project):
            base = await asyncio.to_thread(self.store.base, project["id"])
            return await asyncio.to_thread(clearing_as_it_began, base, blueprint)
        if self._from_a_file(project):
            base = await asyncio.to_thread(self.store.base, project["id"])
            if base:
                return base
        return await asyncio.to_thread(build_preview, blueprint)

    async def _made_again(
        self, project: dict[str, Any], blueprint: EnvironmentBlueprint, edits: list[dict[str, Any]]
    ) -> dict[str, Any]:
        """The world from its beginning, with every change that was made to it since."""
        first = await self._first_scene(project, blueprint)
        return await asyncio.to_thread(replay, blueprint, first, edits, self.store.kept_floor)

    async def rebuild(self, project_id: str) -> dict[str, Any]:
        async with self.lock:
            project = self.store.get(project_id)
            if project is None:
                raise ProjectNotFound("Project not found.")
            blueprint_payload = project.get("blueprint")
            if not blueprint_payload:
                raise GenerationError("This project has no blueprint yet. Generate an environment first.")
            blueprint = EnvironmentBlueprint.model_validate(blueprint_payload)
            plan = build_plan(blueprint)
            preview = await self._made_again(project, blueprint, project.get("scene_edits") or [])
            plan = execute_plan(plan, preview)
            report = validate_blueprint(blueprint, (project.get("validation") or {}).get("repairs", []))
            report = add_placement_checks(report, blueprint, preview)
            return self.store.save_generation(
                project_id,
                name=blueprint.name,
                prompt=project.get("prompt", ""),
                blueprint=blueprint.model_dump(),
                plan=plan,
                preview=preview,
                validation=report.model_dump(),
                engine=project.get("engine") or {},
                record_history=False,
                scene_edits=project.get("scene_edits") or [],
            )

    async def apply_edits(
        self, project_id: str, batch: SceneEditBatch, said: tuple[str, str] | None = None
    ) -> dict[str, Any]:
        """Validate a command batch against one saved project and save it atomically.

        ``said`` is a chat message that the studio carried out itself, and its answer.
        """
        async with self.lock:
            asked = Asked("", looking_at=batch.near) if batch.near else None
            before = self.store.get(project_id) if said else None
            applied = await self._apply_edits_unlocked(project_id, batch, said and said[0], asked=asked)
            if any(change["type"] in ("bring_floor", "take_out_floor") for change in applied["changes"]):
                # Much changes at once, so the person hears what did.
                applied["said"] = describe(applied["changes"], [], applied["project"]["preview"]["objects"])[0]
            if not said or before is None:
                return applied
            engine = self._chat_fallback_engine(
                [], duration_ms=0, reason="A sentence about a part of a model, which needs no local AI.")
            return await self._record_chat(
                project_id, said[0], self._chat_edit_result(applied, engine, before, said[1]))

    async def _apply_edits_unlocked(
        self, project_id: str, batch: SceneEditBatch, description: str | None = None, asked: Asked | None = None
    ) -> dict[str, Any]:
        """Apply one batch as one undo step. What was ``asked`` for in chat also gets a place to stand."""
        project = self.store.get(project_id)
        if project is None:
            raise ProjectNotFound("Project not found.")
        batch = await asyncio.to_thread(
            normalize_edit_units, batch, self.settings.story_height_m
        )
        blueprint_payload = project.get("blueprint")
        if not blueprint_payload:
            raise SceneEditError("Generate an environment before applying scene edits.")
        try:
            blueprint = EnvironmentBlueprint.model_validate(blueprint_payload)
        except Exception as exc:  # Saved project data must not turn an edit into a 500.
            raise SceneEditError("This project has an invalid saved blueprint. Rebuild it before editing.") from exc

        scene_edits, planned = project.get("scene_edits") or [], blueprint
        blueprint, setting_changes = apply_blueprint_settings(blueprint, batch.commands)
        if setting_changes:
            if self._from_a_file(project):
                where = "a file" if project["engine"]["provider"] == OPENED else "the land of its master"
                raise SceneEditError(f"This world came from {where}, so its land and time of day can't be made again. "
                                     "The Sky, Water and Ground tools can change it.")
            only_light = all(change["type"] == "set_lighting" for change in setting_changes)
            if is_clearing(project) and not only_light:
                raise SceneEditError("This place was laid out by hand, so its land can't be made again. "
                                     "The Ground tools can change it.")
            if project.get("preview") and only_light:
                preview = relit(project["preview"], planned, blueprint)
            else:
                self._check_size(project, blueprint)
                preview = await self._made_again(project, blueprint, scene_edits)
        else:
            preview = project.get("preview")
            if not preview:
                raise SceneEditError("This project has no saved scene to edit. Rebuild it first.")

        preview, floor_edits, floor_changes = await self._with_floors(project, blueprint, preview, batch.commands)
        sea = next((command for command in reversed(batch.commands) if isinstance(command, SetOcean)), None)
        sea_edits: list[dict[str, Any]] = []
        sea_changes: list[dict[str, Any]] = []
        if sea:
            preview, sea_edits, sea_changes = await self._with_ocean(project, blueprint, preview, scene_edits, sea)
        # The land is made from the blueprint. Everything else changes what is on it.
        object_commands = [command for command in batch.commands
                           if not isinstance(command, (SetTerrain, SetOcean, BringFloor, TakeOutFloor))]
        library = {**starters(), **(project.get("asset_library") or {})}
        wanted = {command.asset_id for command in object_commands
                  if isinstance(command, (AddAssetInstance, ReplaceModel))}
        if wanted - library.keys():
            # Something that was made in another world.
            library = {**await asyncio.to_thread(self.store.created), **library}
        if asked:
            object_commands = await asyncio.to_thread(settle, preview, library, object_commands, asked)
        preview, new_edits, object_changes = await asyncio.to_thread(
            apply_object_commands, blueprint, preview, object_commands, library,
            await asyncio.to_thread(self._copied_from, project_id, object_commands),
        )
        new_edits = sea_edits + new_edits
        if floor_edits or brought(scene_edits):
            new_edits = floor_edits + with_ground(new_edits, preview)
        if len(scene_edits) + len(new_edits) > MAX_PERSISTED_OBJECT_EDITS:
            raise SceneEditError(
                f"This project can save at most {MAX_PERSISTED_OBJECT_EDITS} object edit operations."
            )

        plan = execute_plan(build_plan(blueprint), preview)
        report = validate_blueprint(
            blueprint, (project.get("validation") or {}).get("repairs", [])
        )
        report = add_placement_checks(report, blueprint, preview)
        history = project.get("edit_history") or {"entries": [], "cursor": 0}
        cursor = history["cursor"]
        entries = history["entries"][:cursor]
        changes = setting_changes + floor_changes + sea_changes + object_changes
        rebuild_history = setting_changes or floor_changes or sea_changes or any(
            isinstance(cmd, (SetTerrainMaterial, SetGrass, SetWind, SetSwimming, SetMusic, SetSound, AddSoundFile,
                             RemoveSoundFile, AddSoundVersion, UseSoundVersion, RemoveSoundVersion,
                             UpsertWater, RemoveWater, SetAtmosphere,
                             SaveAtmospherePreset, ApplyAtmospherePreset, SetLighting,
                             SetSpell, RemoveSpell, SetViews)) for cmd in object_commands
        )
        delta = None if rebuild_history else await asyncio.to_thread(object_delta, project["preview"], preview)
        steps = [f"Brought {change['name']} in" if change["type"] == "bring_floor" else f"Took {change['name']} out"
                 for change in floor_changes]
        steps += [change["type"].replace("_", " ") for change in setting_changes + sea_changes + object_changes]
        label = description or ", ".join(steps)
        entries.append({
            "label": (label or "Scene edit")[:160],
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "before_blueprint": blueprint_payload,
            "after_blueprint": blueprint.model_dump(),
            "edits": new_edits,
            "changes": changes,
            "object_delta": delta,
        })
        saved = self.store.save_generation(
            project_id,
            name=blueprint.name,
            prompt=project.get("prompt", ""),
            blueprint=blueprint.model_dump(),
            plan=plan,
            preview=preview,
            validation=report.model_dump(),
            engine=project.get("engine") or {},
            record_history=False,
            scene_edits=scene_edits + new_edits,
            edit_history={"entries": entries, "cursor": cursor + 1},
        )
        if made := created.after_edit(project_id, object_changes, preview["objects"]):
            await asyncio.to_thread(self.store.note_created, made)
        return {"project": saved, "changes": changes}

    async def together(self, wish: TogetherRequest, emit: EventEmitter | None = None) -> dict[str, Any]:
        """A new master, made from words, with worlds that were made apart joined in it."""
        await asyncio.to_thread(self.floors.can_go_together, wish)
        master = self.store.create(wish.name)["id"]
        placed: list[str] = []
        try:
            await self.generate(master, wish.words, emit, size_m=wish.size_m)
            if emit:
                await emit({"event": "stage", "stage": "join", "status": "running", "ts": time.time(),
                            "message": "Joining the worlds…"})
            async with self.lock:
                for world in wish.worlds:
                    place = PlaceRequest(x=world.x, z=world.z, size_m=SMALLEST_M, turn=world.turn)
                    await asyncio.to_thread(self.floors.start, master, "world", place, None, world.id)
                    placed.append(world.id)
                self.store.rename(master, wish.name)
                batch = SceneEditBatch.model_validate({"commands": [
                    {"type": "bring_floor", "floor": number} for number in range(1, len(placed) + 1)]})
                return (await self._apply_edits_unlocked(master, batch))["project"]
        except BaseException:
            # Nothing half done stays behind: the worlds are on their own again.
            for world_id in placed:
                self.store.set_place(world_id, None, None)
            self.store.delete(master)
            raise

    async def _floors_in_chat(
        self, project: dict[str, Any], message: str, progress: Callable[[str], Awaitable[None]]
    ) -> tuple[dict[str, Any], str | None] | None:
        """Bring floors in or take them out, as a sentence says. On a floor, it is the master that changes."""
        maps = await asyncio.to_thread(self.floors.maps, project["id"])
        applied: dict[str, Any] = {"project": project, "changes": []}
        try:
            commands = floors_chat.read(message, maps, project["id"])
            if commands is None:
                return None
            await progress("Bringing it into the master…" if commands[0]["type"] == "bring_floor"
                           else "Taking it out of the master…")
            batch = SceneEditBatch.model_validate({"commands": commands})
            applied = await self._apply_edits_unlocked(maps["master"]["id"], batch, message)
        except SceneEditError as exc:
            return applied, str(exc)
        if maps["master"]["id"] == project["id"]:
            return applied, None
        said = describe(applied["changes"], [], applied["project"]["preview"]["objects"])[0]
        # The person is on the floor, and stays there.
        return {"project": project, "changes": []}, said

    async def _with_floors(
        self, project: dict[str, Any], blueprint: EnvironmentBlueprint, preview: dict[str, Any], commands: list[Any]
    ) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
        """Bring floors in or take them out, before anything else in the same batch."""
        edits: list[dict[str, Any]] = []
        changes: list[dict[str, Any]] = []
        stale = False
        for command in commands:
            if not isinstance(command, (BringFloor, TakeOutFloor)):
                continue
            so_far = project | {"scene_edits": (project.get("scene_edits") or []) + edits}
            at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            edit, change, scene = await asyncio.to_thread(self.floors.step, so_far, preview, command, at)
            edits.append(edit)
            changes.append(change)
            if scene is None:
                stale = True
            else:
                preview = scene
        if stale:
            # A floor that was in already, or goes: the master is made again around it.
            preview = await self._made_again(project, blueprint, (project.get("scene_edits") or []) + edits)
        return preview, edits, changes

    async def _with_ocean(
        self, project: dict[str, Any], blueprint: EnvironmentBlueprint, preview: dict[str, Any],
        edits: list[dict[str, Any]], wish: SetOcean,
    ) -> oceans.Made:
        """The world with its sea as somebody wants it. A sea that came in before needs the world as it was first."""
        first = await self._first_scene(project, blueprint) if oceans.has_one(edits) else None
        return await asyncio.to_thread(oceans.with_ocean, blueprint, preview, first, edits, wish)

    def _check_size(self, project: dict[str, Any], blueprint: EnvironmentBlueprint) -> None:
        """A map keeps the size of its place, and a master stays large enough for its maps."""
        size = blueprint.terrain.size_m
        if project.get("place") and project.get("master_id") and size != project["place"]["size_m"]:
            raise SceneEditError("This map lies on a bigger world, so it keeps its size of "
                                 f"{project['place']['size_m']:g} m.")
        for floor in self.floors.maps(project["id"])["floors"] if not project.get("master_id") else []:
            if not place_of(floor["place"]).fits(size):
                raise SceneEditError(
                    f"{floor['name']} wouldn't fit on a world of {size:g} m. Move it further in first.")

    def _copied_from(self, project_id: str, commands: list[Any]) -> dict[str, list[dict[str, Any]]]:
        """The objects of the other worlds that these commands copy from."""
        worlds: dict[str, list[dict[str, Any]]] = {}
        for command in commands:
            other = command.from_project if isinstance(command, DuplicateObject) else None
            if not other or other == project_id or other in worlds:
                continue
            project = self.store.get(other)
            if project is None:
                raise SceneEditError("The world this was copied from is gone.")
            worlds[other] = (project.get("preview") or {}).get("objects") or []
        return worlds

    async def set_edit_cursor(self, project_id: str, target: int) -> dict[str, Any]:
        """Restore a saved edit batch boundary and rebuild the preview from its recipe."""
        async with self.lock:
            project = await asyncio.to_thread(self.store.get, project_id)
            if project is None:
                raise ProjectNotFound("Project not found.")
            history = project.get("edit_history") or {"entries": [], "cursor": 0}
            entries, cursor = history["entries"], history["cursor"]
            if target < 0 or target > len(entries):
                raise SceneEditError("That edit history position does not exist.")
            if target == cursor:
                return project
            edits = list(project.get("scene_edits") or [])
            if target < cursor:
                count = sum(len(entry["edits"]) for entry in entries[target:cursor])
                if count:
                    edits = edits[:-count]
                payload = entries[target]["before_blueprint"]
            else:
                for entry in entries[cursor:target]:
                    edits.extend(entry["edits"])
                payload = entries[target - 1]["after_blueprint"]
            blueprint = EnvironmentBlueprint.model_validate(payload)
            crossed = entries[min(target, cursor):max(target, cursor)]
            if project.get("preview") and all(entry.get("object_delta") is not None for entry in crossed):
                preview = await asyncio.to_thread(
                    restore_object_deltas, project["preview"], crossed, forward=target > cursor
                )
            else:
                preview = await self._made_again(project, blueprint, edits)
            plan = execute_plan(build_plan(blueprint), preview)
            report = validate_blueprint(blueprint, (project.get("validation") or {}).get("repairs", []))
            report = add_placement_checks(report, blueprint, preview)
            return await asyncio.to_thread(
                self.store.save_generation, project_id,
                name=blueprint.name, prompt=project.get("prompt", ""),
                blueprint=blueprint.model_dump(), plan=plan, preview=preview,
                validation=report.model_dump(), engine=project.get("engine") or {},
                record_history=False, scene_edits=edits,
                edit_history={"entries": entries, "cursor": target},
            )

    async def with_its_spell(
        self, project: dict[str, Any], prompt: str, emit: EventEmitter | None = None
    ) -> dict[str, Any]:
        """A new world with what its prompt names that is made last: a bridge, and the spell somebody begins with."""
        if words := wishes.for_a_new_world(prompt):
            project = (await self.chat_edit(project["id"], words, emit=emit))["project"]
        asked = await asyncio.to_thread(spell_chat.read, prompt, project)
        if asked is None or asked.spell is None:
            return project
        # A new world begins with one. Designs to pick from would stand between somebody and their world.
        return (await self.chat_edit(project["id"], prompt, emit=emit, at_once=True))["project"]

    async def chat_edit(
        self,
        project_id: str,
        message: str,
        *,
        selected_object_id: str | None = None,
        looking_at: tuple[float, float] | None = None,
        play_from: tuple[float, float, float] | None = None,
        looking_from: tuple[float, float] | None = None,
        emit: EventEmitter | None = None,
        at_once: bool = False,
    ) -> dict[str, Any]:
        """Interpret a user message, validate every command, then atomically save its edits. `at_once` makes a spell
        without offering designs of it."""
        message = message.strip()
        if not message:
            raise GenerationError("Say what to change, like \"Add three streetlights\".")
        if len(message) > 1200:
            raise GenerationError("That message is too long. Keep it under 1200 characters.")

        async def progress(text: str) -> None:
            if emit:
                await emit({"event": "stage", "message": text})

        async with self.lock:
            project = self.store.get(project_id)
            if project is None:
                raise ProjectNotFound("Project not found.")
            if not project.get("blueprint") or not project.get("preview"):
                raise SceneEditError("Generate an environment before applying scene edits.")
            objects = (project.get("preview") or {}).get("objects") or []
            if selected_object_id and not any(
                obj.get("id") == selected_object_id for obj in objects
            ):
                raise SceneEditError("That object isn't in this world any more. Pick another one and try again.")
            if not selected_object_id and re.search(
                r"\b(?:it|its|this object|that object|him|her|he|she|them|they)\b", message, re.I
            ):
                # What the last messages changed, past the ones that changed nothing.
                turns = (project.get("chat_messages") or [])[-4:]
                changes = next((turn["changes"] for turn in reversed(turns) if turn.get("changes")), [])
                ids = {each for change in changes
                       for each in (change.get("object_id"), *(change.get("object_ids") or []))}
                before = [obj for obj in objects if obj.get("id") in ids]
                # "Them" after three wolves came are all three.
                group = (len(before) > 1 and len({obj.get("label") for obj in before}) == 1
                         and all(map(is_creature, before)))
                if len(before) == 1 or group:
                    selected_object_id = before[0]["id"]

            asked = Asked(message, selected_object_id, looking_at)
            started = time.perf_counter()
            model_results: list[dict[str, Any]] = []
            model_status = None
            model_error: str | None = None
            too_much = False
            await progress("Reading your words…")

            # What goes in and out of the master is read exactly too, on the master and on a floor.
            joined = await self._floors_in_chat(project, message, progress)
            if joined is not None:
                applied, reply = joined
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A step with a floor, which needs no local AI.",
                )
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, reply)
                )
            async def spells_offered(asked: spell_chat.Asked, engine: EngineInfo, by: str) -> dict[str, Any]:
                """Several designs of a spell to pick from. Nothing is in the world yet."""
                notes = tuple(note for note in asked.notes if not note.startswith(spell_chat.UNSAID))
                recipe = spell_designs.recipe_of(asked.spell, notes, asked.free, asked.anybody, asked.about)
                made = await asyncio.to_thread(spell_designs.fresh, recipe, random.Random(uuid.uuid4().hex))
                kept = {"kind": "spell", "rounds": [{"title": "First designs", "designs": made}],
                        "question": spell_designs.STYLE, "picked": [], "by": by, "recipe": asdict(recipe)}
                result = self._chat_edit_result(
                    {"project": project, "changes": []}, engine, project, spell_designs.offer(recipe, made))
                return await self._record_chat(project_id, message, result | {"designs": kept})

            async def enemies_offered(recipe: enemy_designs.Recipe, engine: EngineInfo, by: str) -> dict[str, Any]:
                """Several designs of an enemy to pick from. Nothing is in the world yet."""
                made = await asyncio.to_thread(enemy_designs.fresh, recipe, random.Random(uuid.uuid4().hex))
                kept = {"kind": "enemy", "rounds": [{"title": "First designs", "designs": made}],
                        "question": enemy_designs.STYLE, "picked": [], "by": by, "recipe": asdict(recipe)}
                result = self._chat_edit_result(
                    {"project": project, "changes": []}, engine, project, enemy_designs.offer(recipe, made))
                return await self._record_chat(project_id, message, result | {"designs": kept})

            # "Make it green" right after designs were shown is about those.
            if again := await self._designs_changed(project, message):
                return again

            # "Give the wolf horns" is about one that's there, also where a knight could be a person.
            if looks := await asyncio.to_thread(creature_changes, message, objects, selected_object_id):
                applied = await self._apply_edits_unlocked(project_id, looks, message)
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about a creature, which needs no local AI.")
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, None))

            # An enemy comes in several designs. What the rules don't understand of it goes to the AI, if there is one.
            foe = None if at_once else await asyncio.to_thread(enemy_designs.read, message)
            if foe is not None and not (foe.left_out and self.settings.model_configured):
                return await enemies_offered(foe, self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about an enemy, which needs no local AI."), "rules")

            # What has no body yet says so, with ways to get one, before an AI makes something else of it.
            if foe is None and not at_once and (none := await asyncio.to_thread(enemy_designs.missing, message)):
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A creature without a body yet, which needs no local AI.")
                return await self._record_chat(project_id, message, self._chat_edit_result(
                    {"project": project, "changes": []}, engine, project, nobody_like(*none)))

            # So are sentences about spells: twenty shards on Q are twenty shards on Q.
            spell = await asyncio.to_thread(spell_chat.read, message, project)
            if spell is not None and spell.new and not at_once:
                return await spells_offered(spell, self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about a spell, which needs no local AI."), "rules")
            if spell is not None:
                applied = {"project": project, "changes": []}
                try:
                    batch, reply = await asyncio.to_thread(
                        spell_chat.carry_out, spell, project, play_from, looking_at)
                    if batch is not None:
                        applied = await self._apply_edits_unlocked(project_id, batch, message)
                except ValueError as exc:
                    reply = str(exc)
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about a spell, which needs no local AI.",
                )
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, reply)
                )

            async def offered(done: people_chat.Directed, engine: EngineInfo) -> dict[str, Any]:
                """Several designs to pick from, in place of one person. Nothing is in the world yet."""
                made = await asyncio.to_thread(self._designs, project, done.recipe)
                rounds = [{"title": "First designs", "designs": made}]
                reply = f"Here are {designs.COUNT} designs to pick from, for {done.about}"
                result = self._chat_edit_result({"project": project, "changes": []}, engine, project, reply)
                kept = {"kind": "person", "rounds": rounds, "question": designs.STYLE, "picked": []}
                kept["recipe"] = asdict(done.recipe)
                return await self._record_chat(project_id, message, result | {"designs": kept})

            async def directed(direction: people_chat.Direction | str, reason: str) -> dict[str, Any]:
                """Carries out what was asked of people, or only answers when it is an answer."""
                applied: dict[str, Any] = {"project": project, "changes": []}
                try:
                    if isinstance(direction, str):
                        raise SceneEditError(direction)
                    done = await asyncio.to_thread(
                        people_chat.carry_out, direction, project, selected_object_id, looking_at
                    )
                    if done.recipe:
                        return await offered(done, self._chat_fallback_engine(
                            model_results, duration_ms=int((time.perf_counter() - started) * 1000), reason=reason
                        ))
                    applied = await self._apply_edits_unlocked(project_id, done.batch, message)
                    reply = done.reply
                except SceneEditError as exc:
                    reply = str(exc)
                engine = self._chat_fallback_engine(
                    model_results, duration_ms=int((time.perf_counter() - started) * 1000), reason=reason
                )
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, reply)
                )

            if answered := await self._about_designs(project, message, looking_at):
                return answered

            # Simple directions for people are read exactly, whether or not there is a local AI.
            direction = await asyncio.to_thread(people_chat.read, message, project, selected_object_id)
            if direction is not None:
                return await directed(direction, "A simple direction for people, which needs no local AI.")

            # So are the ones about taking a sound further in another program, and about its versions.
            wish = further_chat.read(message) if project.get("preview") else None
            if wish is not None:
                applied, reply = {"project": project, "changes": []}, further_chat.answer(wish, project["preview"])
                if wish.version:
                    try:
                        batch = SceneEditBatch.model_validate(
                            {"commands": [further_chat.version_wanted(wish, project["preview"])]})
                        applied, reply = await self._apply_edits_unlocked(project_id, batch, message), None
                    except ValueError as exc:
                        reply = str(exc)
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about sound, which needs no local AI.",
                )
                result = self._chat_edit_result(applied, engine, project, reply)
                if not wish.version and (wish.of != "music" or project["preview"].get("music")):
                    result["further"] = {"of": wish.of, "program": wish.program}
                return await self._record_chat(project_id, message, result)

            # So are the ones about how loud something is, and which music plays.
            heard = sound_edit(message)
            if heard is not None:
                applied, reply = {"project": project, "changes": []}, None
                try:
                    applied = await self._apply_edits_unlocked(project_id, heard, message)
                except SceneEditError as exc:
                    reply = str(exc)
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about sound, which needs no local AI.",
                )
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, reply)
                )

            # So are several things in one sentence, and the sea.
            if wish := wishes.read(message):
                return await self._wished(project, message, wish, asked, started)

            # So is a house or a wall to add: several designs come first, and nothing is built until one is picked.
            for kind, maker in BUILT.items():
                recipe = await asyncio.to_thread(maker.read, message, project.get("preview") or {}, selected_object_id)
                if recipe is not None:
                    return await self._build(project, message, kind, recipe, asked, started)

            # And so is a wall that should be taller, thicker or have a door, and a river, a lake or a waterfall.
            seen = project.get("preview") or {}
            if changed := (
                wall_chat.change(message, seen, selected_object_id)
                or bridge_chat.change(message, seen, selected_object_id)
                or wishes.change(message, project)
                or await asyncio.to_thread(grass_chat.change, message, project, looking_at, selected_object_id)
                or await asyncio.to_thread(water_chat.make, message, seen, looking_at)
                or water_chat.change(message, seen)
            ):
                applied, (edit, reply) = {"project": project, "changes": []}, changed
                try:
                    if edit:
                        applied = await self._apply_edits_unlocked(
                            project_id, SceneEditBatch.model_validate({"commands": [edit]}), message)
                except (SceneEditError, ValidationError) as exc:
                    reply = str(exc) if isinstance(exc, SceneEditError) else "I can't make that with these measures."
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="A sentence about a wall, water or grass, which needs no local AI.")
                return await self._record_chat(
                    project_id, message, self._chat_edit_result(applied, engine, project, reply))

            # And so are the everyday ones: "add three benches by the road", "make it bigger", "turn on the rain".
            quick = await asyncio.to_thread(
                quick_chat.read, message, project, selected_object_id, looking_at, looking_from)
            if quick is not None:
                applied, reply = {"project": project, "changes": []}, None
                try:
                    if quick.commands:
                        batch = SceneEditBatch.model_validate({"commands": quick.commands})
                        applied = await self._apply_edits_unlocked(
                            project_id, batch, message,
                            replace(asked, at=quick.at, placed=tuple(batch.commands) if quick.placed else ()))
                except (SceneEditError, ValidationError) as exc:
                    reply = str(exc) if isinstance(exc, SceneEditError) else "I can't make that with these measures."
                engine = self._chat_fallback_engine(
                    [], duration_ms=int((time.perf_counter() - started) * 1000),
                    reason="An everyday sentence, which needs no local AI.")
                more, kept = quick.more, None
                if reply is None and not at_once and (kept := await asyncio.to_thread(self._others, applied, quick)):
                    more = f"{more} {more_designs.OFFER}".strip()
                if reply is None and more:
                    said = self._chat_edit_result(applied, engine, project)["reply"] if quick.commands else ""
                    reply = f"{said} {more}".strip()
                result = self._chat_edit_result(applied, engine, project, reply)
                return await self._record_chat(project_id, message, result | ({"designs": kept} if kept else {}))

            if self.settings.model_configured:
                try:
                    model_status = await self.manager.ensure_ready(progress if emit else None)
                    summary = compact_scene_summary(
                        project, message, selected_object_id, await asyncio.to_thread(self.floors.maps, project_id),
                        self.settings.llama_ctx)
                    previous_output: str | None = None
                    validation_errors: list[str] = []
                    for attempt in range(2):
                        await progress("Working out the change…" if not attempt else "Looking at it once more…")
                        asking = edit_messages(
                            message,
                            summary,
                            selected_object_id=selected_object_id,
                            previous_output=previous_output,
                            errors=validation_errors if attempt else None,
                        )
                        if room_left(asking, self.settings.llama_ctx) < ANSWER // 4:
                            raise ModelOutOfRoom("The request and the world leave no room for an answer.")
                        model_result = await self.manager.complete(
                            asking,
                            seed=signals.seed_from_prompt(message),
                            max_tokens=ANSWER,
                            temperature=0.1,
                            response_schema=EDIT_RESPONSE_SCHEMA,
                        )
                        model_results.append(model_result)
                        previous_output = str(model_result.get("text") or "")
                        if model_result.get("finish_reason") == "length":
                            # It ran into the end of its room, so what is there can't be read.
                            if attempt:
                                raise ModelOutOfRoom("The local model's answer was cut short twice.")
                            previous_output, validation_errors = previous_output[:300], [
                                "The answer was too long and was cut off. Use fewer commands: one kind selector, or "
                                "one command with several object_ids."]
                            continue
                        try:
                            normalized, notes = normalize_chat_proposal(message, _extract_json(previous_output))
                            proposal = ChatEditProposal.model_validate(normalized)
                            if not proposal.commands:
                                raise ValueError(
                                    "The proposal was empty. Return a command for a clear supported edit, "
                                    "or leave it empty if the request needs clarification."
                                )
                            alone = proposal.commands[0] if len(proposal.commands) == 1 else None
                            if isinstance(alone, (AddPerson, DirectPerson)):
                                done = await asyncio.to_thread(
                                    people_chat.carry_out, alone, project, selected_object_id, looking_at
                                )
                                if done.recipe:
                                    engine = self._chat_model_engine(model_status, model_results, notes)
                                    return await offered(done, engine)
                            if isinstance(alone, SetSpell) and alone.spell.id is None and not at_once:
                                engine = self._chat_model_engine(model_status, model_results, notes)
                                return await spells_offered(spell_chat.Asked(spell=alone.spell, new=True), engine, "ai")
                            if foe is not None and (recipe := enemy_designs.recipe_of(foe, proposal.commands)):
                                engine = self._chat_model_engine(model_status, model_results, notes)
                                return await enemies_offered(recipe, engine, "ai")
                            batch, reply, placed = await asyncio.to_thread(
                                people_chat.expand, proposal.commands, project, selected_object_id, looking_at
                            )
                            if enemy := await asyncio.to_thread(
                                spell_chat.enemy_for, batch.commands, project, play_from, looking_at
                            ):
                                batch, placed = SceneEditBatch(commands=[*batch.commands, *enemy]), [*placed, *enemy]
                            await progress("Making the change…")
                            applied = await self._apply_edits_unlocked(
                                project_id, batch, message, replace(asked, placed=tuple(placed))
                            )
                            engine = self._chat_model_engine(model_status, model_results, notes)
                            result = self._chat_edit_result(applied, engine, project, reply)
                            return await self._record_chat(project_id, message, result)
                        except (ValidationError, SceneEditError, ValueError) as exc:
                            validation_errors = (
                                _validation_messages(exc)
                                if isinstance(exc, ValidationError)
                                else [str(exc)[:500]]
                            )
                            if attempt == 1:
                                model_error = (
                                    "The local model returned invalid edit commands twice: "
                                    + "; ".join(validation_errors[:3])
                                )
                except (ModelUnavailable, ModelError) as exc:
                    model_error = str(exc)
                    too_much = isinstance(exc, ModelOutOfRoom)
            else:
                model_error = "No local model is configured."

            if not self.settings.allow_heuristic_fallback:
                if too_much:
                    raise GenerationError(TOO_MUCH)
                raise GenerationError(
                    "The local AI couldn't make that change, so nothing changed. Try saying it another way. "
                    + (model_error or "Start the local AI and try again.")
                )

            await progress("Trying it without the AI…")
            # The words about people that can be read, with a reply that names the others.
            without = model_error or "Read without the local AI."
            direction = await asyncio.to_thread(people_chat.read, message, project, selected_object_id, False)
            if direction is not None:
                return await directed(direction, without)
            fallback_batch = deterministic_edit(message, project, selected_object_id)
            if fallback_batch is not None:
                try:
                    applied = await self._apply_edits_unlocked(project_id, fallback_batch, message, asked)
                except (ValidationError, SceneEditError) as exc:
                    model_error = f"The deterministic fallback could not safely apply that edit: {exc}"
                    applied = {"project": project, "changes": []}
            elif answer := people_chat.not_a_person(message):
                return await directed(answer, without)
            else:
                applied = {"project": project, "changes": []}

            elapsed_ms = int((time.perf_counter() - started) * 1000)
            engine = self._chat_fallback_engine(
                model_results,
                duration_ms=elapsed_ms,
                reason=model_error or "The deterministic fallback did not find a supported simple edit.",
            )
            if model_error:
                log.info(
                    "Scene chat used deterministic fallback for project %s: %s",
                    project_id,
                    model_error,
                )
            said = TOO_MUCH if too_much and not applied["changes"] else None
            return await self._record_chat(project_id, message, self._chat_edit_result(applied, engine, project, said))

    async def _build(
        self, project: dict[str, Any], message: str, kind: str, recipe: Any, asked: Asked, started: float
    ) -> dict[str, Any]:
        """Designs to pick from for one thing. Several at once, such as three houses, are built right away."""
        maker, project_id = BUILT[kind], project["id"]
        blueprint = EnvironmentBlueprint.model_validate(project["blueprint"])
        applied: dict[str, Any] = {"project": project, "changes": []}
        kept = None
        try:
            made = [] if kind == "bridge" else await asyncio.to_thread(maker.make, recipe, blueprint)
            if kind == "bridge":
                where = await asyncio.to_thread(bridge_chat.place, project, recipe, asked.looking_at or (0.0, 0.0),
                                                asked.selected_object_id)
                made = await asyncio.to_thread(maker.make, recipe, blueprint)
                kept = self._kept(kind, recipe, made, where)
                reply = maker.offer(recipe, made, where)
            elif recipe.count == 1:
                where, at = await asyncio.to_thread(self._place_of, project, recipe.where, asked)
                kept = self._kept(kind, recipe, made, where, at)
                reply = maker.offer(recipe, made, where)
            else:
                commands = [maker.command_of(made[i % len(made)]) for i in range(recipe.count)]
                applied = await self._apply_edits_unlocked(
                    project_id, SceneEditBatch.model_validate({"commands": commands}), message, asked)
                reply = maker.answer(recipe, made)
        except (SceneEditError, ValidationError) as exc:
            what = "building" if kind == "block" else kind
            reply = str(exc) if isinstance(exc, SceneEditError) else f"A {what} with these measures can't be built."
        engine = self._chat_fallback_engine(
            [], duration_ms=int((time.perf_counter() - started) * 1000),
            reason=f"A {kind} to add, which needs no local AI.")
        result = self._chat_edit_result(applied, engine, project, reply)
        return await self._record_chat(project_id, message, result | ({"designs": kept} if kept else {}))

    @staticmethod
    def _kept(kind: str, recipe: Any, made: list[dict[str, Any]], where: str | None,
              at: Sequence[float] | None = None, turn: float | None = None) -> dict[str, Any]:
        """What a message keeps of the designs beside it."""
        return {"kind": kind, "rounds": [{"title": "First designs", "designs": made}], "question": None, "picked": [],
                "where": where, "at": at and [*at], "turn": turn, "recipe": asdict(recipe)}

    async def _wished(
        self, project: dict[str, Any], message: str, wish: wishes.Wish, asked: Asked, started: float
    ) -> dict[str, Any]:
        """Everything that a sentence asks for: land and water at once, and designs to pick from for the last thing."""
        blueprint = EnvironmentBlueprint.model_validate(project["blueprint"])
        applied: dict[str, Any] = {"project": project, "changes": []}
        kept = None
        try:
            preview, edits, made = project["preview"], project.get("scene_edits") or [], None
            edit = wishes.ocean_wish(wish, asked.looking_at)
            if edit and wishes.has_it(edit, wish, project):
                edit = None
            if edit:
                preview, new, _ = await self._with_ocean(
                    project, blueprint, preview, edits, SetOcean.model_validate(edit))
                made, edits = new[0]["ocean"], edits + new
            around = project | {"preview": preview, "scene_edits": edits}
            plan = await asyncio.to_thread(wishes.carry_out, wish, around, blueprint, made, asked)
            commands = [*([edit] if edit else []), *plan.commands]
            if commands:
                applied = await self._apply_edits_unlocked(
                    project["id"], SceneEditBatch.model_validate({"commands": commands}), message)
            if plan.recipe is not None:
                kept = self._kept(plan.kind, plan.recipe, plan.designs, plan.where, plan.at, plan.turn)
            sea = next((change for change in applied["changes"] if change["type"] == "set_ocean"), None)
            said = [wishes.ocean_said(sea["ocean"], sea["gone"], not wishes.had_sea(project))] if sea else []
            if not edit and wish.of("ocean", "island") and not wishes.in_a_lake(wish):
                said.append(wishes.HAS_IT)
            reply = " ".join([*said, *plan.said])
        except (SceneEditError, ValidationError) as exc:
            reply = str(exc) if isinstance(exc, SceneEditError) else "I can't make things with these measures."
        engine = self._chat_fallback_engine(
            [], duration_ms=int((time.perf_counter() - started) * 1000),
            reason="A sentence about land, water and buildings, which needs no local AI.")
        result = self._chat_edit_result(applied, engine, project, reply)
        return await self._record_chat(project["id"], message, result | ({"designs": kept} if kept else {}))

    @staticmethod
    def _place_of(project: dict[str, Any], words: str, asked: Asked) -> tuple[str | None, list[float] | None]:
        """Where a message wants something, in its own words, and the spot. A place beside a road is found later."""
        if road := along_a_road(asked.message):
            return road, None
        near = asked.looking_at or (0.0, 0.0)
        at = whereabouts.find(words, project, near, asked.selected_object_id) if words else None
        return (words, [*at]) if at else (None, None)

    def _others(self, applied: dict[str, Any], quick: quick_chat.Quick) -> dict[str, Any] | None:
        """What a message keeps of the designs beside the one tree or car that it put in the world."""
        recipe = more_designs.recipe_of(quick.commands[0]) if len(quick.commands) == 1 else None
        added = [change["object_id"] for change in applied["changes"] if change["type"] == "add_object"]
        if recipe is None or len(added) != 1:
            return None
        project = applied["project"]
        standing = next(obj for obj in project["preview"]["objects"] if obj["id"] == added[0])
        made = more_designs.beside(recipe, EnvironmentBlueprint.model_validate(project["blueprint"]), standing)
        return self._kept("more", recipe, made, None) | {"picked": [made[0]["id"]], "placed": added[0]}

    async def _swap(
        self, project: dict[str, Any], turn: dict[str, Any], kept: dict[str, Any], design: dict[str, Any],
        looking_at: tuple[float, float] | None, at: tuple[float, float] | None = None, turn_to: float = 0.0,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """A design on its place, or in the place of the house or wall that a message built, as one step to undo."""
        mine = kept.get("group") or [kept.get("placed")]
        group = [obj for obj in project["preview"]["objects"] if obj["id"] in mine]
        standing = group[0] if group else None
        try:
            made = PLACED[kept["kind"]].command_of(design, standing)
            if kept["kind"] == "bridge" and not standing and (at or not kept.get("where")):
                recipe = bridge_chat.Recipe(**kept["recipe"])
                near = at or looking_at or (0.0, 0.0)
                await asyncio.to_thread(bridge_chat.place, project, recipe, near, None, near, turn_to)
                made = bridge_chat.laid(made, recipe.lies or {})
            command = AddObject.model_validate(made)
            # A group comes as one, each of them turned a little. Another design takes the place of every one.
            several = [command, *(AddObject.model_validate(PLACED[kept["kind"]].command_of(design, each))
                                  for each in group[1:])]
            if not group:
                several += [command.model_copy(update={"rotation_y": round(math.sin(nth * 2.4) * 0.6, 2)})
                            for nth in range(1, design.get("count") or 1)]
        except (KeyError, ValidationError) as exc:
            raise designs.NoDesign("This design can't be read.") from exc
        gone = [{"type": "delete_objects", "object_ids": [each["id"] for each in group]}] if group else []
        batch = SceneEditBatch.model_validate({"commands": [*gone, *several]})
        # One that takes another's place knows where it stands.
        spot = at or (tuple(kept["at"]) if kept.get("at") else None)
        if spot and not at and kept.get("turn") is not None:
            turn_to = kept["turn"]
        elif spot and not at and looking_at:
            turn_to = math.atan2(looking_at[0] - spot[0], looking_at[1] - spot[1])
        asked = None if standing or kept["kind"] == "bridge" else Asked(
            turn["message"], None, looking_at, at=spot, turn=turn_to)
        applied = await self._apply_edits_unlocked(project["id"], batch, turn["message"], asked)
        said = f" {kept['where']}" if kept.get("where") and not at else ""
        reply = f"{design['name']} stands{' there now' if standing else said or ' in the world'}."
        if len(several) > 1:
            where = " there now" if standing else said or " in the world"
            reply = f"{len(several)} {plural(design['name'].lower())} stand{where}."
        result = self._chat_edit_result(applied, EngineInfo.model_validate(turn["engine"]), project, reply)
        added = [change["object_id"] for change in applied["changes"] if change["type"] == "add_object"]
        return result, {"designs": kept | {"picked": [design["id"]], "placed": added[-1]} | (
            {"group": added} if len(added) > 1 else {})}

    @staticmethod
    def _designs(
        project: dict[str, Any], recipe: designs.Recipe, like: designs.Design | None = None
    ) -> list[designs.Design]:
        clothes = people.wardrobe(EnvironmentBlueprint.model_validate(project["blueprint"]))
        rng = random.Random(uuid.uuid4().hex)
        return designs.alike(recipe, like, clothes, rng) if like else designs.fresh(recipe, clothes, rng)

    def _set_of(
        self, project_id: str, turn_id: str
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], Any]:
        """A world, the message with the designs, the designs, and what they are made from."""
        project = self.store.get(project_id)
        if project is None:
            raise ProjectNotFound("Project not found.")
        turn = next((turn for turn in project.get("chat_messages") or [] if turn.get("id") == turn_id), None)
        if not turn or not turn.get("designs"):
            raise designs.NoDesign("These designs aren't in this world.")
        try:
            made_from = {**PLACED, "spell": spell_designs}.get(turn["designs"]["kind"], designs).Recipe
            return project, turn, turn["designs"], made_from(**turn["designs"]["recipe"])
        except (TypeError, KeyError) as exc:
            raise designs.NoDesign("These designs can't be read.") from exc

    @staticmethod
    def _one_of(kept: dict[str, Any], design_id: str) -> dict[str, Any]:
        for each in kept["rounds"]:
            for design in each["designs"]:
                if design["id"] == design_id:
                    return design
        raise designs.NoDesign("That design isn't one of these.")

    async def more_designs(
        self, project_id: str, turn_id: str, like: str | None = None, answer: str | None = None
    ) -> dict[str, Any]:
        """Another round: close to one design, from the answer to the question, or just others."""
        async with self.lock:
            project, _, kept, recipe = await asyncio.to_thread(self._set_of, project_id, turn_id)
            change = {"designs": await asyncio.to_thread(self._another_round, project, kept, recipe, like, answer)}
            return {"project": await asyncio.to_thread(self.store.change_chat, project_id, turn_id, change)}

    def _another_round(
        self,
        project: dict[str, Any],
        kept: dict[str, Any],
        recipe: Any,
        like: str | None,
        answer: str | None,
    ) -> dict[str, Any]:
        if kept["kind"] == "spell":
            liked = self._one_of(kept, like) if like else None
            more = spell_designs.another(recipe, kept, liked, answer, random.Random(uuid.uuid4().hex))
            return kept | {"rounds": [*kept["rounds"], more], "recipe": asdict(recipe)}
        if maker := PLACED.get(kept["kind"]):
            blueprint = EnvironmentBlueprint.model_validate(project["blueprint"])
            more = maker.another(recipe, kept, blueprint, self._one_of(kept, like) if like else None,
                                 **({"answer": answer} if maker is enemy_designs else {}))
            return kept | {"rounds": [*kept["rounds"], more], "recipe": asdict(recipe)}
        if len(kept["rounds"]) >= designs.MAX_ROUNDS:
            raise designs.NoDesign("That's a lot of designs. Pick one, or describe somebody new.")
        title, liked = "Others", self._one_of(kept, like) if like else None
        if answer:
            title = designs.answered(recipe, answer)
        elif liked:
            title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}"
        rounds = [*kept["rounds"], {"title": title, "designs": self._designs(project, recipe, liked)}]
        question = designs.STYLE if recipe.drawn is None else designs.CHANGE
        return kept | {"rounds": rounds, "question": question, "recipe": asdict(recipe)}

    async def pick_design(
        self, project_id: str, turn_id: str, design_id: str, looking_at: tuple[float, float] | None = None,
        at: tuple[float, float] | None = None, turn: float = 0.0,
        play_from: tuple[float, float, float] | None = None,
    ) -> dict[str, Any]:
        """Puts one design in the world, as one step to undo. The others stay with the message."""
        async with self.lock:
            result, picked = await self._pick_unlocked(project_id, turn_id, design_id, looking_at, at, turn, play_from)
            change = {key: result[key] for key in ("reply", "changes", "links", "edited_at")} | picked
            return {**result, "project": await asyncio.to_thread(self.store.change_chat, project_id, turn_id, change)}

    async def keep_design(self, project_id: str, turn_id: str, design_id: str) -> None:
        """Remembers a design for every world. It isn't placed anywhere."""
        _, _, kept, _ = await asyncio.to_thread(self._set_of, project_id, turn_id)
        thing = self._one_of(kept, design_id).get("thing")
        entry = created.entry_of(project_id, thing | {"id": f"edit_{thing['id']}"}) if thing else None
        if entry is None:
            raise designs.NoDesign("This design can't be kept without placing it.")
        await asyncio.to_thread(self.store.note_created, [entry])

    async def _pick_unlocked(
        self, project_id: str, turn_id: str, design_id: str, looking_at: tuple[float, float] | None,
        at: tuple[float, float] | None = None, turn_to: float = 0.0,
        play_from: tuple[float, float, float] | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """The edit that a pick comes to, and what to write into the message with the designs."""
        project, turn, kept, recipe = await asyncio.to_thread(self._set_of, project_id, turn_id)
        design = self._one_of(kept, design_id)
        if kept["kind"] == "spell":
            try:
                asked = spell_chat.Asked(spell_designs.picked(design, recipe.spell.get("key")))
                batch, reply = await asyncio.to_thread(spell_chat.carry_out, asked, project, play_from, looking_at)
            except (KeyError, ValidationError) as exc:
                raise designs.NoDesign("This design can't be read.") from exc
            except ValueError as exc:
                raise designs.NoDesign(str(exc)) from exc
            applied = await self._apply_edits_unlocked(project_id, batch, turn["message"])
            result = self._chat_edit_result(applied, EngineInfo.model_validate(turn["engine"]), project, reply)
            return result, {"designs": kept | {"picked": [*kept["picked"], design_id]}}
        if kept["kind"] in PLACED:
            return await self._swap(project, turn, kept, design, looking_at, at, turn_to)
        try:
            command = await asyncio.to_thread(people_chat.designed, recipe, design, project, looking_at)
            batch = SceneEditBatch.model_validate({"commands": [command]})
        except (KeyError, TypeError, ValidationError) as exc:
            raise designs.NoDesign("This design can't be read.") from exc
        applied = await self._apply_edits_unlocked(project_id, batch, turn["message"])
        engine = EngineInfo.model_validate(turn["engine"])
        reply = recipe.reply or f"{design['name']} is in the world."
        result = self._chat_edit_result(applied, engine, project, reply)
        return result, {"designs": kept | {"picked": [*kept["picked"], design_id]}}

    async def _designs_changed(self, project: dict[str, Any], message: str) -> dict[str, Any] | None:
        """Another round of the spells that were just shown, each with what a sentence changes. None when it's about
        something else, or when one of them was picked already: then that one changes."""
        last = (project.get("chat_messages") or [None])[-1]
        kept = (last or {}).get("designs")
        if not kept or kept["kind"] not in ("spell", "enemy") or kept["picked"]:
            return None
        if kept["kind"] == "enemy":
            recipe: Any = enemy_designs.Recipe(**kept["recipe"])
            more = await asyncio.to_thread(enemy_designs.changed, recipe, kept, message)
        else:
            recipe = spell_designs.Recipe(**kept["recipe"])
            more = await asyncio.to_thread(
                spell_designs.changed, recipe, kept, message, spell_chat.read_change)
        if more is None:
            return None
        engine = self._chat_fallback_engine([], duration_ms=0, reason="A change to designs, which needs no local AI.")
        said = f"Here they are again, with that: {len(more['designs'])} designs to pick from."
        result = self._chat_edit_result({"project": project, "changes": []}, engine, project, said)
        now = kept | {"rounds": [*kept["rounds"], more], "recipe": asdict(recipe)}
        return await self._record_chat(project["id"], message, result | {"designs": now})

    async def _about_designs(
        self, project: dict[str, Any], message: str, looking_at: tuple[float, float] | None
    ) -> dict[str, Any] | None:
        """Answers "the second one" or "more realistic" right after designs were shown. None for any other message."""
        last = (project.get("chat_messages") or [None])[-1]
        kept = (last or {}).get("designs")
        own = {"spell": spell_designs, "enemy": enemy_designs}.get((kept or {}).get("kind", ""))
        words = {"wishes": own.WISHES} if own else {}
        wish = designs.read(message, kept, **words) if kept else None
        if wish is None:
            return None
        project_id, turn_id = project["id"], last["id"]
        why = "A choice between designs, which needs no local AI."
        engine = self._chat_fallback_engine([], duration_ms=0, reason=why)
        try:
            if wish.pick:
                result, picked = await self._pick_unlocked(project_id, turn_id, wish.pick, looking_at)
                await asyncio.to_thread(self.store.change_chat, project_id, turn_id, picked)
                return await self._record_chat(project_id, message, result)
            _, _, kept, recipe = await asyncio.to_thread(self._set_of, project_id, turn_id)
            more = await asyncio.to_thread(self._another_round, project, kept, recipe, wish.like, wish.answer)
            said = f"Here are {designs.COUNT} more: {more['rounds'][-1]['title'].lower()}."
        except (designs.NoDesign, SceneEditError) as exc:
            more, said = None, str(exc)
        result = self._chat_edit_result({"project": project, "changes": []}, engine, project, said)
        return await self._record_chat(project_id, message, result | ({"designs": more} if more else {}))

    async def _record_chat(
        self, project_id: str, message: str, result: dict[str, Any]
    ) -> dict[str, Any]:
        turn = {key: result[key] for key in ("reply", "changes", "links", "edited_at", "engine")}
        turn["message"] = message
        if "designs" in result:
            turn["designs"] = result["designs"]
        if "further" in result:
            # The studio puts a button under the answer that opens the way there.
            turn["further"] = result["further"]
        saved = await asyncio.to_thread(self.store.append_chat, project_id, turn)
        if saved is None:
            raise ProjectNotFound("Project not found.")
        return {**result, "project": saved}

    @staticmethod
    def _chat_model_engine(
        status, results: list[dict[str, Any]], normalizations: list[str] | None = None
    ) -> EngineInfo:
        durations = [result.get("duration_ms") for result in results]
        prompt_values = [result.get("prompt_tokens") for result in results]
        completion_values = [result.get("completion_tokens") for result in results]
        duration_ms = sum(value for value in durations if type(value) is int)
        prompt_tokens = sum(value for value in prompt_values if type(value) is int)
        completion_tokens = sum(value for value in completion_values if type(value) is int)
        tokens_per_second = (
            round(completion_tokens / (duration_ms / 1000), 1)
            if completion_tokens and duration_ms > 0
            else None
        )
        model_name = getattr(status, "model", None) or next(
            (result.get("model") for result in reversed(results) if result.get("model")),
            "Local model",
        )
        return EngineInfo(
            kind="llm",
            ai=True,
            name=str(model_name),
            provider="llama.cpp",
            duration_ms=duration_ms,
            load_ms=getattr(status, "load_ms", None),
            prompt_tokens=prompt_tokens or None,
            completion_tokens=completion_tokens or None,
            tokens_per_second=tokens_per_second,
            attempts=len(results),
            normalizations=normalizations or [],
        )

    @staticmethod
    def _chat_fallback_engine(
        results: list[dict[str, Any]], *, duration_ms: int, reason: str
    ) -> EngineInfo:
        prompt_values = [
            result.get("prompt_tokens") for result in results
            if type(result.get("prompt_tokens")) is int
        ]
        completion_values = [
            result.get("completion_tokens") for result in results
            if type(result.get("completion_tokens")) is int
        ]
        return EngineInfo(
            kind="heuristic",
            ai=False,
            name="Deterministic scene edit",
            provider="built-in",
            duration_ms=duration_ms,
            prompt_tokens=sum(prompt_values) if prompt_values else 0,
            completion_tokens=sum(completion_values) if completion_values else 0,
            attempts=len(results),
            fallback_reason=reason,
        )

    @staticmethod
    def _chat_edit_result(
        applied: dict[str, Any], engine: EngineInfo, before: dict[str, Any], said: str | None = None
    ) -> dict[str, Any]:
        def objects(project: dict[str, Any]) -> list[dict[str, Any]]:
            return (project.get("preview") or {}).get("objects") or []

        project, about = applied["project"], engine.model_dump()
        reply, links = describe(applied.get("changes") or [], objects(before), objects(project))
        entries = (project.get("edit_history") or {}).get("entries") or []
        # The step in the history that this message made, so the studio can offer to undo it.
        edited_at = entries[-1]["at"] if applied.get("changes") and entries else None
        if said:
            reply, links = said, links_in(said, applied.get("changes") or [], objects(project))
        reply = reply or nothing_changed(about)
        return {**applied, "reply": reply, "links": links, "edited_at": edited_at, "engine": about}
