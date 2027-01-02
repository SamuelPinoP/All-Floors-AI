"""Other designs of a tree or a car that the chat just put in the world, for the person to pick another one.

What they asked for stands there at once. Its others wait with the message and take its place when one is picked,
as with houses. They differ in how they grew or how they are built, never only in color.
"""

from __future__ import annotations

import random
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.engines import cars
from app.engines.blockout import TREES
from app.schemas import EnvironmentBlueprint
from app.services.chat_edit_fallback import CAR_PAINT
from app.services.designs import COUNT, MAX_ROUNDS, NoDesign
from app.services.scene_edits import AddObject, new_object, shape_of
from app.services.tree_rows import AGED, size_of

Command = dict[str, Any]
OFFER = "Three other designs of it are under See the designs."
# Close to a tree, and never so much smaller or larger that the studio takes it for one of another age.
_KINS = (("Fuller", "Wider, with another crown", 1.10, 1.0), ("Taller", "Higher and slimmer", 0.95, 1.08),
         ("Smaller", "A little smaller all over", 0.95, 0.95), ("Other", "As large, and grown another way", 1.0, 1.0))
_PAINTS = {"Red": "#b23a32", "Blue": "#3f5f86", "White": "#e3e2dc", "Black": "#26292d", "Green": "#4b5a45",
           "Yellow": "#d2a12c", "Silver": "#8b9298"}


@dataclass
class Recipe:
    """What the designs are made from: the edit that stands in the world, and what its words left open."""

    command: Command
    # Words gave the kind of tree, its age, or the paint of a car. Those stay as they are.
    species: str | None = None
    age: str | None = None
    color: str | None = None
    seen: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Way:
    """One way for a tree to have grown, next to a grown one of its kind."""

    name: str
    says: str
    wide: float = 1.0
    high: float = 1.0
    age: str = "grown"
    leaves: str | None = None


_GROWN = {
    "oak": (Way("Old oak", "Much wider, with dead limbs in its crown", age="old"),
            Way("Young oak", "Slim, and not yet five metres high", age="young"),
            Way("Autumn oak", "Brown and gold leaves, a little lower", 1.06, 0.9, leaves="#b07a35")),
    "birch": (Way("Old birch", "Three stems from one foot, and long hanging twigs", age="old"),
              Way("Young birch", "A thin white stem, five metres high", age="young"),
              Way("Autumn birch", "Yellow leaves on a slimmer crown", 0.9, 1.05, leaves="#d1a63a")),
    "willow": (Way("Old willow", "A thick crooked trunk, and shoots down to the ground", age="old"),
               Way("Young willow", "A light round head, four metres high", age="young"),
               Way("Spring willow", "Fresh yellow-green shoots, a little narrower", 0.9, 1.06, leaves="#a9b857")),
    "poplar": (Way("Old poplar", "Over twenty metres, with gaps in its crown", age="old"),
               Way("Young poplar", "A thin column, six metres high", age="young"),
               Way("Autumn poplar", "A yellow column", 1.05, 0.96, leaves="#d3b03c")),
    "apple": (Way("Old apple tree", "Low and wide, on a crooked trunk", age="old"),
              Way("Young apple tree", "As high as a door, with its first apples", age="young"),
              Way("Autumn apple tree", "Turning yellow, and a little rounder", 1.06, 0.96, leaves="#b9973f")),
    "pine": (Way("Tall pine", "A quarter higher, and slim", 0.95, 1.28),
             Way("Young pine", "Dense down to the ground, and half as high", 0.62, 0.5),
             Way("Blue pine", "Bluish needles on a wider crown", 1.18, 0.95, leaves="#4f7a72")),
    "palm": (Way("Tall palm", "A third higher, on a thin trunk", 0.95, 1.34),
             Way("Low palm", "Not much higher than a house door", 0.9, 0.55),
             Way("Dry palm", "Yellowed leaves that hang", 1.05, 1.06, leaves="#a59a4d")),
    "dead": (Way("Tall bare tree", "A third higher, with fewer limbs", 0.9, 1.34),
             Way("Broken trunk", "Low and thick", 0.8, 0.5),
             Way("Wide bare tree", "Limbs that reach far out", 1.34, 0.95)),
}
# Where nobody said which tree, the others are of other kinds, those that differ most from a plain one first.
_KINDS = ("birch", "willow", "pine", "oak", "poplar", "apple")
_SAYS = {
    "oak": "As wide as it is high, on a short thick trunk", "birch": "A white stem, and twigs that hang",
    "willow": "A round crown that hangs down to the ground", "poplar": "A column, eighteen metres high",
    "apple": "Low and round, with apples", "pine": "A fir with needles down to its foot",
    "palm": "A bare trunk under a crown of fronds", "dead": "Bare limbs", "broadleaf": "A plain leafy tree",
}
_LABELS = {"broadleaf": "Tree", "dead": "Bare tree", "apple": "Apple tree"}
_AGES = {"Old": "old", "Young": "young"}


def recipe_of(command: Command) -> Recipe | None:
    """What others to offer beside something that a sentence added. None where there are none."""
    if command.get("kind") == "tree":
        species = str(command.get("species") or "")
        if species not in _SAYS:
            return None
        return Recipe(command, None if species == "broadleaf" else species,
                      _AGES.get(str(command["label"]).split()[0]))
    # Somebody who asks for a van wants a van.
    if command.get("kind") == "vehicle" and command.get("car") and command["label"] in ("Car", "Vehicle"):
        return Recipe(command, color=None if command["color"] == CAR_PAINT else str(command["color"]))
    return None


def _tree(recipe: Recipe, species: str, way: Way | None, rng: random.Random) -> tuple[Command, str]:
    across, high, leaves, _ = TREES[species]
    age = recipe.age or (way.age if way else "grown")
    across, high = size_of(species, age) or (across * AGED[age], high * AGED[age])
    label = way.name if way else _LABELS.get(species, species.capitalize())
    if recipe.age and not way:
        label = f"{recipe.age.capitalize()} {label[0].lower()}{label[1:]}"
    share = rng.uniform(0.96, 1.05)
    if way:
        across, high = across * way.wide, high * way.high
    command = recipe.command | {
        "label": label, "species": species, "color": way.leaves if way and way.leaves else leaves,
        "size": (round(across * share, 2), round(high * share, 2), round(across * share, 2)),
        "shape": rng.randrange(60),
    }
    return command, way.says if way else _SAYS[species]


def _trees(recipe: Recipe, rng: random.Random) -> list[tuple[Command, str]]:
    if recipe.species and recipe.age:
        # An old oak stays old, so the others are of the same age.
        return _versions(recipe.command, rng)
    if recipe.species:
        return [_tree(recipe, recipe.species, way, rng) for way in _GROWN[recipe.species]]
    return [_tree(recipe, species, None, rng) for species in _KINDS]


def _cars(recipe: Recipe) -> list[tuple[Command, str]]:
    return [(recipe.command | {"label": car.name, "car": name, "color": recipe.color or car.color},
             car.says) for name, car in cars.KINDS.items()]


def _versions(liked: Command, rng: random.Random) -> list[tuple[Command, str]]:
    """Close to one that somebody liked: a tree of the same kind and age that grew another way, a car as it comes
    from another year and another owner."""
    wide, high, deep = liked["size"]
    noun = str(liked["label"])[0].lower() + str(liked["label"])[1:]
    if liked["kind"] == "vehicle":
        paints = rng.sample([name for name, paint in _PAINTS.items() if paint != liked["color"]], COUNT)
        return [(liked | {"label": f"{name} {noun}"[:80], "color": _PAINTS[name]}, "The same one in another paint")
                for name in paints]
    first = int(liked.get("shape") or 0)
    return [(liked | {"label": f"{name} {noun}"[:80], "shape": (first + 1 + i) % 60,
                      "size": (round(wide * broad, 2), round(high * tall, 2), round(deep * broad, 2))}, says)
            for i, (name, says, broad, tall) in enumerate(_KINS)]


def _design(blueprint: EnvironmentBlueprint, command: Command, says: str) -> dict[str, Any]:
    design_id = uuid.uuid4().hex[:10]
    command = command | {"position": (0, 0, 0), "rotation_y": 0}
    thing = new_object(blueprint, AddObject.model_validate(command), [], f"design_{design_id}")
    return {"id": design_id, "name": command["label"], "differs": says, "thing": thing, "command": command}


def make(recipe: Recipe, blueprint: EnvironmentBlueprint, like: dict[str, Any] | None = None,
         count: int = COUNT) -> list[dict[str, Any]]:
    rng = random.Random(uuid.uuid4().hex)
    if like:
        found = _versions(like["command"], rng)
    else:
        found = _trees(recipe, rng) if recipe.command["kind"] == "tree" else _cars(recipe)
        # Those that weren't shown yet come first.
        found.sort(key=lambda each: recipe.seen.count(each[0]["label"]))
    found = found[:count]
    recipe.seen += [command["label"] for command, _ in found]
    return [_design(blueprint, command, says) for command, says in found]


def beside(recipe: Recipe, blueprint: EnvironmentBlueprint, standing: dict[str, Any]) -> list[dict[str, Any]]:
    """The one that stands in the world, and three others. Picking the first again brings back the very same one."""
    mine = recipe.command | {"size": tuple(standing["size"])}
    says = _SAYS[str(mine["species"])] if standing["kind"] == "tree" else cars.KINDS[mine["car"]].says
    if standing["kind"] == "tree":
        mine["shape"] = shape_of(standing)
    recipe.seen.append(cars.KINDS[mine["car"]].name if "car" in mine else str(mine["label"]))
    first = _design(blueprint, mine, says)
    first["thing"] = standing | {"id": first["thing"]["id"]}
    return [first, *make(recipe, blueprint, count=COUNT - 1)]


def another(
    recipe: Recipe, kept: dict[str, Any], blueprint: EnvironmentBlueprint, liked: dict[str, Any] | None
) -> dict[str, Any]:
    """One more round of designs."""
    if len(kept["rounds"]) >= MAX_ROUNDS:
        raise NoDesign("That's a lot of designs. Pick one, or ask for another tree or car.")
    title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}" if liked else "Others"
    return {"title": title, "designs": make(recipe, blueprint, liked)}


def command_of(design: dict[str, Any], instead: dict[str, Any] | None = None) -> Command:
    """The edit for a design. One that takes the place of another stands where that one stands."""
    command = dict(design["command"])
    if instead:
        command |= {"position": instead["position"], "rotation_y": instead.get("rotation_y") or 0}
    return command
