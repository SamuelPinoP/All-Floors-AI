"""One master and the floors under it (#353).

A floor is a world of its own that has a place on a bigger one, its master. Bringing it in is one edit of the
master, so it can be undone like any other. The master keeps a copy of the floor as it was then (a version), and
is always made again the same way: its own land, the newest version of each floor in it, and every change that
was made in the master by hand on top. So work on a floor never loses work in the master.

When both changed the same thing, the change in the master stays, unless the floor was brought in with ``theirs``.
What the floor no longer has goes from the master too.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.engines.cut import cut
from app.engines.join import Floor, join
from app.engines.rivers import height_at
from app.engines.seam import Place
from app.schemas import EnvironmentBlueprint
from app.services.scene_edits import BringFloor, SceneEditError, TakeOutFloor, apply_scene_edit_log
from app.services.spells import FREE, MAX_SPELLS
from app.store import Store

SMALLEST_M = 100
MOST_FLOORS = 24
# The provider of a floor whose first scene was cut out of its master.
CUT = "land"
# What a master needs of a floor. Its sky, its picture and its undo steps stay with it.
CONTENT = ("theme", "terrain", "terrain_material", "water", "rivers", "water_features", "hidden_water_ids", "roads",
           "paths", "objects", "landmark", "spells")

Kept = Callable[[str], dict[str, Any] | None]


class PlaceRequest(BaseModel):
    """Where a floor lies on its master, in metres from the middle."""

    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=-1000, le=1000, allow_inf_nan=False)
    z: float = Field(ge=-1000, le=1000, allow_inf_nan=False)
    size_m: float = Field(ge=SMALLEST_M, le=2000, allow_inf_nan=False)
    turn: int = Field(default=0, ge=0, le=3)


class PlacedWorld(BaseModel):
    """A saved world and where its middle comes to lie."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=40)
    x: float = Field(ge=-1000, le=1000, allow_inf_nan=False)
    z: float = Field(ge=-1000, le=1000, allow_inf_nan=False)
    turn: int = Field(default=0, ge=0, le=3)


class TogetherRequest(BaseModel):
    """Worlds that were made apart, and the land that lies around them."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=60)
    words: str = Field(min_length=8, max_length=2000)
    size_m: float = Field(ge=SMALLEST_M, le=2000, allow_inf_nan=False)
    worlds: list[PlacedWorld] = Field(min_length=2, max_length=MOST_FLOORS)


def place_of(saved: dict[str, Any]) -> Place:
    return Place(float(saved["x"]), float(saved["z"]), float(saved["size_m"]), int(saved.get("turn") or 0))


# --------------------------------------------------------------- what is in a master
def brought(edits: list[dict[str, Any]]) -> dict[int, dict[str, Any]]:
    """The floors that are in a master, each with the edit that last brought it in."""
    now: dict[int, dict[str, Any]] = {}
    for edit in edits:
        if edit.get("type") == "bring_floor":
            now[edit["floor"]] = edit
        elif edit.get("type") == "take_out_floor":
            now.pop(edit["floor"], None)
    return now


def content_of(project: dict[str, Any]) -> dict[str, Any]:
    """A floor's world the way it goes into the master."""
    preview = project["preview"]
    content = {key: preview[key] for key in CONTENT if key in preview}
    terrain = content["terrain"]
    content["terrain"] = {key: value for key, value in terrain.items() if key not in ("erosion", "hydrology")}
    content["made"] = _made(project)
    return content


def _made(project: dict[str, Any]) -> str:
    """Stays the same while a floor is worked on, and changes when it is made anew from other words."""
    blueprint = project.get("blueprint") or {}
    parts = {key: blueprint.get(key) for key in ("theme", "terrain", "buildings", "roads", "props", "vegetation",
                                                 "people", "water")}
    return _digest(parts | {"by": (project.get("engine") or {}).get("provider") == CUT})[:12]


def _digest(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def version_of(content: dict[str, Any]) -> str:
    return _digest(content)[:24]


# --------------------------------------------------------------- making a master again
def replay(
    blueprint: EnvironmentBlueprint, base: dict[str, Any], edits: list[dict[str, Any]], kept: Kept
) -> dict[str, Any]:
    """A master from its own land: the newest version of every floor, and all that was changed by hand."""
    now = brought(edits)
    if not now:
        return apply_scene_edit_log(blueprint, base, _adapted(edits, base, {}))
    # Where each floor came in for good, and where the last wish for the floor's own version stands.
    starts: dict[int, int] = {}
    theirs: dict[int, int] = {}
    for index, edit in enumerate(edits):
        if edit.get("type") == "take_out_floor":
            starts.pop(edit["floor"], None)
        elif edit.get("type") == "bring_floor":
            starts.setdefault(edit["floor"], index)
            if edit.get("theirs"):
                theirs[edit["floor"]] = index
    state, waiting = base, []
    then: dict[int, dict[str, Any]] = {}

    def settle() -> None:
        nonlocal state, waiting
        if waiting:
            state = apply_scene_edit_log(blueprint, state, _adapted(waiting, state, now))
            waiting = []

    for index, edit in enumerate(edits):
        kind = edit.get("type")
        if kind == "take_out_floor":
            then.pop(edit["floor"], None)
        elif kind == "bring_floor":
            number = edit["floor"]
            then[number] = edit
            if number in now and starts[number] == index:
                settle()
                state = _with(state, _floor(now[number], kept))
        else:
            waiting.append(edit | {"_then": dict(then), "_theirs": {n for n, last in theirs.items() if index < last}})
    settle()
    if state is base:
        state = apply_scene_edit_log(blueprint, base, [])
    return state


def _with(preview: dict[str, Any], floor: Floor) -> dict[str, Any]:
    """The master with one more floor in it: its land and what stands there, and the spells that were made there."""
    joined = join(preview, [floor])
    spells = list(joined.get("spells") or [])
    for spell in floor.preview.get("spells") or []:
        # The master's spells keep their keys.
        held = {other["key"] for other in spells}
        key = next((key for key in (spell["key"], *FREE) if key not in held), None)
        if key and len(spells) < MAX_SPELLS:
            spells.append(spell | {"id": floor.tag + spell["id"], "key": key})
    if spells:
        joined["spells"] = spells
    return joined


def _floor(edit: dict[str, Any], kept: Kept) -> Floor:
    content = kept(edit["version"])
    if content is None:
        raise SceneEditError(f"The saved copy of {edit['name']} is missing, so the master can't be made again.")
    return Floor(edit["floor"], edit["name"], place_of(edit["place"]), content)


def _owner(object_id: str) -> int | None:
    """The floor that an object came from, by its id."""
    head, _, rest = object_id.partition("_")
    return int(head[1:]) if rest and head[:1] == "f" and head[1:].isdigit() else None


def _adapted(
    edits: list[dict[str, Any]], state: dict[str, Any], now: dict[int, dict[str, Any]]
) -> list[dict[str, Any]]:
    """Saved changes as they fit the land and the floors of today.

    What stood on a floor that lies somewhere else now goes with it, everything keeps its height over the ground,
    and a change to something that is gone is left out.
    """
    if not any(edit.get("_then") is not None or edit.get("type") in ("bring_floor", "take_out_floor")
               for edit in edits):
        return edits
    ids = {obj["id"] for obj in state["objects"]}
    terrain = state["terrain"]
    features = {feature["id"]: feature for feature in state.get("water_features") or []}
    hidden = list(state.get("hidden_water_ids") or [])
    spells = list(state.get("spells") or [])
    fitted = []

    def stays(object_id: str, edit: dict[str, Any]) -> bool:
        """Whether a change to this object still counts."""
        if object_id not in ids:
            return False
        number = _owner(object_id)
        if number is None or number not in now:
            return True
        old = edit["_then"].get(number)
        # A floor that was made anew has other things under the same ids.
        return number not in edit["_theirs"] and (old is None or old["made"] == now[number]["made"])

    def carried(position: list[float], edit: dict[str, Any], number: int | None) -> list[float]:
        x, y, z = position
        for name, old in edit["_then"].items():
            if name not in now or old["place"] == now[name]["place"]:
                continue
            before = place_of(old["place"])
            x0, z0, x1, z1 = before.rect
            if name == number or number is None and x0 <= x <= x1 and z0 <= z <= z1:
                x, z = place_of(now[name]["place"]).out(*before.into(x, z))
                break
        if edit.get("ground") is not None:
            y += height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], x, z) - edit["ground"]
        return [round(x, 3), round(y, 3), round(z, 3)]

    for saved in edits:
        kind = saved.get("type")
        if kind in ("bring_floor", "take_out_floor"):
            continue
        edit = {key: value for key, value in saved.items() if key not in ("_then", "_theirs", "ground")}
        saved = {"_then": {}, "_theirs": set()} | saved
        if kind == "add_object":
            if edit["object"]["id"] in ids:
                continue
            ids.add(edit["object"]["id"])
            edit["object"] = edit["object"] | {"position": carried(edit["object"]["position"], saved, None)}
        elif kind in ("update_object", "move_object"):
            object_id = edit["object_id"]
            if not stays(object_id, saved):
                continue
            if kind == "move_object":
                edit["position"] = carried(edit["position"], saved, _owner(object_id))
            elif edit["changes"].get("position"):
                edit["changes"] = edit["changes"] | {
                    "position": carried(edit["changes"]["position"], saved, _owner(object_id))}
        elif kind == "delete_objects":
            edit["object_ids"] = [name for name in edit["object_ids"] if stays(name, saved)]
            ids.difference_update(edit["object_ids"])
        elif kind in ("set_group", "set_parts"):
            edit["object_ids"] = [name for name in edit["object_ids"] if stays(name, saved)]
        elif kind == "set_water_features":
            name = edit.pop("feature_id", None)
            if name is None:
                features = {feature["id"]: feature for feature in edit["features"]}
                hidden = list(edit["hidden"])
            else:
                changed = next((feature for feature in edit["features"] if feature["id"] == name), None)
                if changed is None:
                    features.pop(name, None)
                else:
                    features[name] = changed
                hidden = [item for item in hidden if item != name] + ([name] if name in edit["hidden"] else [])
            edit |= {"features": list(features.values()), "hidden": hidden}
        elif kind == "set_spells":
            name = edit.pop("spell_id", None)
            changed = next((spell for spell in edit["spells"] if spell["id"] == name), None)
            if name is None:
                spells = edit["spells"]
            elif _owner(name) is None or _owner(name) in now:
                # A changed spell takes its key from another one, as it did then.
                key = (changed or {}).get("key")
                spells = [spell for spell in spells if spell["id"] != name and spell["key"] != key]
                spells += [changed] if changed else []
            edit["spells"] = spells
        if edit.get("object_ids") != []:
            fitted.append(edit)
    return fitted


def with_ground(edits: list[dict[str, Any]], preview: dict[str, Any]) -> list[dict[str, Any]]:
    """New changes in a master, each with the height of the ground it was made on."""
    terrain = preview["terrain"]
    marked = []
    for edit in edits:
        position = (edit.get("object") or {}).get("position") or edit.get("position") or (
            edit.get("changes") or {}).get("position")
        if position and edit["type"] in ("add_object", "move_object", "update_object"):
            ground = height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], position[0], position[2])
            edit = edit | {"ground": round(ground, 2)}
        marked.append(edit)
    return marked


# --------------------------------------------------------------- bringing in and taking out
class Floors:
    """The maps under a master: finding, making and placing them, and bringing them in."""

    def __init__(self, store: Store):
        self.store = store
        self._versions: dict[str, tuple[str, str]] = {}

    def version(self, project_id: str) -> str | None:
        """The version a floor would be brought in as now. Kept until its scene is saved again."""
        raw = self.store.raw_scene(project_id)
        if raw is None:
            return None
        mark = hashlib.sha256(raw.encode()).hexdigest()
        if self._versions.get(project_id, ("", ""))[0] != mark:
            project = self.store.get(project_id)
            if project is None or not project.get("preview"):
                return None
            self._versions[project_id] = (mark, version_of(content_of(project)))
        return self._versions[project_id][1]

    def master_of(self, project: dict[str, Any]) -> dict[str, Any] | None:
        return self.store.get(project["master_id"]) if project.get("master_id") else None

    def maps(self, project_id: str) -> dict[str, Any] | None:
        """A master and the maps under it, whichever of them is asked for."""
        project = self.store.get(project_id)
        if project is None:
            return None
        master = self.master_of(project) or project
        now = brought(master.get("scene_edits") or [])
        floors = []
        for floor in self.store.floors(master["id"]):
            number = floor["place"]["number"]
            floors.append(floor | {"number": number, "state": self._state(floor, now.pop(number, None))})
        for number, edit in now.items():
            # Its own world was deleted or stands by itself now. What it brought is still here.
            floors.append({"id": None, "number": number, "name": edit["name"], "prompt": "", "state": "kept",
                           "place": edit["place"] | {"number": number}, "picture_at": None, "updated_at": edit["at"],
                           "has_preview": False, "object_count": 0})
        preview = master.get("preview") or {}
        return {
            "master": {"id": master["id"], "name": master["name"], "updated_at": master["updated_at"],
                       "size_m": (preview.get("terrain") or {}).get("size_m")},
            "floors": sorted(floors, key=lambda floor: floor["number"]),
        }

    def _state(self, floor: dict[str, Any], edit: dict[str, Any] | None) -> str:
        if not floor["has_preview"]:
            return "empty"
        if edit is None:
            return "new"
        place = {key: value for key, value in floor["place"].items() if key != "number"}
        return "in" if edit["place"] == place and edit["version"] == self.version(floor["id"]) else "changed"

    # ------------------------------------------------------------ places
    def _master(self, project_id: str) -> dict[str, Any]:
        master = self.store.get(project_id)
        if master is None or not master.get("preview"):
            raise SceneEditError("Make the big world first. Then maps can go under it.")
        if self.master_of(master):
            raise SceneEditError(f"{master['name']} is a map under another world, so it can't hold maps of its own.")
        return master

    def _free(self, master: dict[str, Any], place: Place, but: int | None = None) -> None:
        """Make sure that a place lies on the master and on no other floor."""
        size = master["preview"]["terrain"]["size_m"]
        if place.size_m > size:
            raise SceneEditError(f"That map is {place.size_m:g} m wide and this world only {size:g} m.")
        if not place.fits(size):
            raise SceneEditError("That place is past the edge of the world. Put it further in.")
        for floor in self.maps(master["id"])["floors"]:
            if floor["number"] != but and place.overlaps(place_of(floor["place"])):
                raise SceneEditError(f"{floor['name']} is there already. Two maps can touch, but not cover each other.")

    def _next_number(self, master: dict[str, Any]) -> int:
        """The first number that no floor has, nor had in a step that can still be undone."""
        used = {floor["place"]["number"] for floor in self.store.floors(master["id"])}
        for entry in (master.get("edit_history") or {}).get("entries") or []:
            used |= {edit["floor"] for edit in entry.get("edits") or [] if edit.get("type") == "bring_floor"}
        used |= brought(master.get("scene_edits") or []).keys()
        number = next(number for number in range(1, 1000) if number not in used)
        if len(self.store.floors(master["id"])) >= MOST_FLOORS:
            raise SceneEditError(f"A world can have {MOST_FLOORS} maps under it.")
        return number

    def _can_be_a_floor(self, world_id: str, master_id: str | None = None) -> dict[str, Any]:
        world = self.store.get(world_id)
        if world is None or not world.get("preview") or world["id"] == master_id:
            raise SceneEditError("Pick a world to put here.")
        if self.master_of(world):
            raise SceneEditError(f"{world['name']} is under another world already.")
        if self.store.floors(world["id"]):
            raise SceneEditError(f"{world['name']} has maps of its own, so it can't go under this one.")
        return world

    def can_go_together(self, wish: TogetherRequest) -> None:
        """Whether these worlds can lie in one, before any of it is made."""
        lying: list[tuple[str, Place]] = []
        for item in wish.worlds:
            world = self._can_be_a_floor(item.id)
            place = Place(item.x, item.z, world["preview"]["terrain"]["size_m"], item.turn)
            if not place.fits(wish.size_m):
                raise SceneEditError(f"{world['name']} doesn't fit there. Put it further in.")
            for name, other in lying:
                if place.overlaps(other):
                    raise SceneEditError(f"{world['name']} and {name} can touch, but not cover each other.")
            lying.append((world["name"], place))

    def start(
        self, master_id: str, how: str, wish: PlaceRequest, name: str | None = None, world_id: str | None = None
    ) -> dict[str, Any]:
        """A new floor: empty until it is described, cut from the master's land, or a world that is there already."""
        master = self._master(master_id)
        saved = wish.model_dump()
        if how == "world":
            world = self._can_be_a_floor(world_id or "", master_id)
            saved["size_m"] = world["preview"]["terrain"]["size_m"]
        self._free(master, place_of(saved))
        number = self._next_number(master)
        name = (name or "").strip()[:60] or f"Floor {number}"
        if how == "world":
            floor = world
        elif how == "land":
            scene = cut(master["preview"], place_of(saved))
            blueprint = EnvironmentBlueprint.model_validate(master["blueprint"]).model_dump()
            blueprint |= {"name": name, "summary": ""}
            blueprint["terrain"]["size_m"] = saved["size_m"]
            # Its things were not made from the plan, so the plan doesn't ask for any.
            blueprint["buildings"]["count"] = blueprint["vegetation"]["count"] = blueprint["people"]["count"] = 0
            blueprint["props"] = []
            blueprint["roads"] |= {"network": "none", "main_roads": 0}
            floor = self.store.add({
                "name": name, "prompt": "", "preview": scene, "base": scene, "blueprint": blueprint,
                "engine": {"kind": "heuristic", "ai": False, "name": "Cut from its master", "provider": CUT,
                           "local": True, "attempts": 0},
                "history": [], "scene_edits": [], "chat_messages": [], "asset_library": {},
                "edit_history": {"entries": [], "cursor": 0}, "plan": None, "validation": None,
            })
        else:
            floor = self.store.create(name)
        placed = self.store.set_place(floor["id"], master_id, {"number": number, **saved})
        assert placed is not None
        return placed

    def move(self, project_id: str, wish: PlaceRequest) -> dict[str, Any]:
        """Put a floor somewhere else on its master. Its size is the size of its land."""
        project = self.store.get(project_id)
        master = self.master_of(project) if project else None
        if project is None or master is None:
            raise SceneEditError("This world isn't under another one.")
        saved = wish.model_dump() | {"number": project["place"]["number"]}
        if project.get("preview"):
            saved["size_m"] = project["place"]["size_m"]
        self._free(master, place_of(saved), saved["number"])
        moved = self.store.set_place(project_id, master["id"], saved)
        assert moved is not None
        return moved

    def leave(self, project_id: str) -> dict[str, Any]:
        """Let a floor stand by itself. What it brought into the master stays there."""
        project = self.store.get(project_id)
        if project is None or not project.get("master_id"):
            raise SceneEditError("This world isn't under another one.")
        alone = self.store.set_place(project_id, None, None)
        assert alone is not None
        return alone

    # ------------------------------------------------------------ into the master
    def step(
        self, master: dict[str, Any], preview: dict[str, Any], command: BringFloor | TakeOutFloor, at: str
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any] | None]:
        """What one command adds to the edits and what it tells the person, with the new scene if it is known."""
        edits = master.get("scene_edits") or []
        now = brought(edits)
        old = now.get(command.floor)
        if isinstance(command, TakeOutFloor):
            if old is None:
                raise SceneEditError(f"Floor {command.floor} isn't in the master.")
            return ({"type": command.type, "floor": command.floor},
                    {"type": command.type, "floor": command.floor, "name": old["name"]}, None)
        floor = next((item for item in self.store.floors(master["id"])
                      if item["place"]["number"] == command.floor), None)
        if floor is None:
            raise SceneEditError(f"There is no floor {command.floor} under this world.")
        project = self.store.get(floor["id"])
        if project is None or not project.get("preview"):
            raise SceneEditError(f"{floor['name']} is still empty. Make its world first, then bring it in.")
        place = {key: value for key, value in floor["place"].items() if key != "number"}
        if place_of(place).size_m != project["preview"]["terrain"]["size_m"]:
            raise SceneEditError(f"The land of {floor['name']} has another size than its place on the master.")
        self._free(master, place_of(place), command.floor)
        content = content_of(project)
        version = version_of(content)
        kept = changed_here(edits, command.floor)
        if old and old["version"] == version and old["place"] == place and not (command.theirs and kept):
            raise SceneEditError(f"{floor['name']} is in the master already, just as it is.")
        self.store.keep_floor(version, content)
        edit = {"type": command.type, "floor": command.floor, "name": floor["name"], "version": version,
                "made": content["made"], "place": place, "theirs": command.theirs, "at": at}
        change = {"type": command.type, "floor": command.floor, "name": floor["name"], "first": old is None,
                  "things": len(content["objects"])}
        if old is None:
            # Nothing was changed on it yet, so it simply comes in on top of what is there.
            return edit, change, _with(preview, Floor(command.floor, floor["name"], place_of(place), content))
        before = self.store.kept_floor(old["version"]) or content
        change |= _compared(before, content, kept, f"f{command.floor}_", old["made"] == content["made"])
        change["moved"] = old["place"] != place
        if command.theirs:
            change["kept"] = []
        return edit, change, None


def changed_here(edits: list[dict[str, Any]], number: int) -> list[str]:
    """The things of a floor that someone changed in the master, since it came in or was last taken as it is."""
    names: dict[str, None] = {}
    for edit in edits:
        if edit.get("floor") == number and (edit["type"] == "take_out_floor" or edit.get("theirs")):
            names.clear()
        for name in (edit.get("object_id"), *(edit.get("object_ids") or ())):
            if name and _owner(name) == number:
                names[name] = None
    return list(names)


def _compared(
    before: dict[str, Any], after: dict[str, Any], kept: list[str], tag: str, same: bool
) -> dict[str, Any]:
    """What is new, different and gone on a floor since it was last brought in."""
    old = {obj["id"]: obj for obj in before["objects"]}
    new = {obj["id"]: obj for obj in after["objects"]}
    differ = {name for name in old.keys() & new.keys() if old[name] != new[name]}
    mine = {name.removeprefix(tag) for name in kept}
    return {
        "added": len(new.keys() - old.keys()), "removed": len(old.keys() - new.keys()), "changed": len(differ),
        "land": any(before.get(key) != after.get(key) for key in ("terrain", "water", "rivers", "roads")),
        # Changed on the floor and in the master: the master's change stays.
        "kept": sorted(tag + name for name in mine & differ) if same else [],
        "anew": not same,
    }

