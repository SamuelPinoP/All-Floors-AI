"""Who lives in a world, what they look like and where they stand.

A person is plain data: a body, a hairstyle, clothes and colours. The studio models them
from it (frontend/src/viewport/character). The same seed always gives the same people.
"""

from __future__ import annotations

import math
import random
from collections.abc import Callable, Iterator
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.engines import layout
from app.engines.figure import Figure
from app.engines.terrain import Heightfield
from app.schemas import HEX_COLOR, EnvironmentBlueprint

Body = Literal["man", "woman"]
Age = Literal["child", "adult", "elder"]
Hairstyle = Literal["tousled", "short", "bun", "long", "ponytail", "curly", "bald"]
Beard = Literal["none", "moustache", "full"]
Hat = Literal["none", "cap", "straw", "beanie", "fedora"]
Top = Literal["jacket", "coat", "shirt", "tee", "dress"]
Shoes = Literal["boots", "shoes"]
Carries = Literal["nothing", "pack", "scarf"]
COLORS = ("skin", "lips", "hair", "eyes", "jacket", "trim", "shirt", "trousers", "boots", "pack", "hatColor")


Doing = Literal["stand", "talk", "wave", "sit", "stroll", "walk"]
Coordinate = Annotated[float, Field(ge=-20_000, le=20_000, allow_inf_nan=False)]


class Persona(BaseModel):
    """What somebody could tell you about themselves. Every line can be edited."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    about: str = Field("", max_length=500)
    wants: str = Field("", max_length=240)
    manner: str = Field("", max_length=160)
    # The name of a voice on the owner's PC. Empty, or a voice that isn't there, gives them one that suits.
    voice: str = Field("", max_length=160)


class Person(BaseModel):
    """How one person looks. The names match `Look` in the studio."""

    model_config = ConfigDict(extra="forbid")

    age: Age = "adult"
    body: Body
    build: Literal[0.93, 1.0, 1.1] = 1.0
    hairstyle: Hairstyle
    beard: Beard = "none"
    hat: Hat = "none"
    top: Top
    shoes: Shoes = "shoes"
    carries: Carries = "nothing"
    skin: str
    lips: str
    hair: str
    eyes: str
    jacket: str = Field(description="The colour of the top, whichever top it is.")
    trim: str
    shirt: str
    trousers: str
    boots: str
    pack: str = "#8a6236"
    hatColor: str = "#8a6236"
    doing: Doing = Field("stand", description="What they do. Those who stroll or walk set off in Play.")
    route: list[tuple[Coordinate, Coordinate]] = Field(
        default_factory=list, max_length=24, description="For walk: where they go from home, x and z in metres."
    )
    route_ends: Literal["back", "round", "stop"] = Field("back", description="What they do at the last stop.")
    persona: Persona | None = Field(None, description="What was written about them, for when they talk.")
    described: str = Field("", max_length=600, description="The words they were made from.")
    face: int = Field(0, ge=0, le=999_999, description="Which face. 0 goes by the object's id.")
    figure: Figure | None = Field(None, description="What is set exactly. The face number decides the rest.")

    @field_validator(*COLORS)
    @classmethod
    def _color(cls, value: str) -> str:
        if not HEX_COLOR.fullmatch(value):
            raise ValueError("colours must be six-digit hex values such as #57c7ff")
        return value.lower()


# Names from many places, short enough to say in a chat.
WOMEN = (
    "Mara",
    "Aisha",
    "Lucia",
    "Ingrid",
    "Mei",
    "Amara",
    "Sofia",
    "Priya",
    "Nora",
    "Yara",
    "Elena",
    "Hana",
    "Zoe",
    "Ines",
    "Freya",
    "Leila",
    "Rosa",
    "Anika",
    "Clara",
    "Naomi",
    "Iris",
    "Fatima",
    "Greta",
    "Olivia",
    "Tala",
    "Vera",
    "Camila",
    "Dina",
)
MEN = (
    "Tomas",
    "Kofi",
    "Diego",
    "Lars",
    "Wei",
    "Omar",
    "Mateo",
    "Arjun",
    "Felix",
    "Idris",
    "Pavel",
    "Kenji",
    "Hugo",
    "Samir",
    "Bruno",
    "Ravi",
    "Emil",
    "Jonas",
    "Andre",
    "Malik",
    "Oscar",
    "Tariq",
    "Nico",
    "Leo",
    "Anton",
    "Rui",
    "Marcos",
    "Silas",
)

# Skin with lips that suit it, and the hair that often goes with it.
SKINS = (
    ("#f0c8a8", "#c4705f", ("#d6b06c", "#8a5a33", "#a8512c", "#3d281c")),
    ("#e6b68f", "#ba6a5a", ("#6e4022", "#3a2418", "#b98a4e", "#2a1c15")),
    ("#d9a37a", "#ab6250", ("#2b1b14", "#3a2418", "#4d3020")),
    ("#c98d68", "#a65f4d", ("#1d1512", "#2b1b14", "#3a2418")),
    ("#a86d48", "#8f4c3f", ("#1a1210", "#2b1b14")),
    ("#8d5a3c", "#7a3f37", ("#1a1210", "#1d1512")),
    ("#6e432c", "#5e342b", ("#15100e", "#1a1210")),
    ("#543222", "#4a2a25", ("#120e0c", "#15100e")),
)
EYES = ("#4a2f1c", "#5a3b22", "#3d2a1e", "#4d7a8c", "#5f7f56", "#6d6a58")
GREY = ("#b8b2aa", "#9a938a", "#d6d2cb")

# What people wear where: tops for men and women, hats, and colours for tops and trousers.
Wardrobe = dict[str, Any]
RURAL: Wardrobe = {
    "man": {"shirt": 5, "jacket": 3, "tee": 2, "coat": 1},
    "woman": {"dress": 5, "shirt": 3, "tee": 1, "jacket": 2},
    "hats": {"none": 6, "straw": 3, "cap": 1},
    "boots": 0.6,
    "tops": ("#a3543f", "#6f8a5b", "#c99a4b", "#5d7690", "#8a6b4a", "#b9a27c", "#7d4a55", "#4f6b62"),
    "trims": ("#e8d2a0", "#efe6d2", "#d98e3f"),
    "trousers": ("#4a4338", "#5d6b78", "#6b4f38", "#39424e", "#77694f"),
}
CITY: Wardrobe = {
    "man": {"shirt": 4, "tee": 4, "jacket": 3, "coat": 2},
    "woman": {"dress": 3, "tee": 3, "shirt": 2, "coat": 2, "jacket": 2},
    "hats": {"none": 8, "cap": 2, "beanie": 1},
    "boots": 0.25,
    "tops": ("#2f6f78", "#d9d2c1", "#b5482f", "#40566e", "#4f7d62", "#e2b04a", "#7c5b86", "#c46a5a", "#8fa3b5"),
    "trims": ("#e9e3d6", "#d98e3f", "#33404a"),
    "trousers": ("#2d3a52", "#33363b", "#c9b48a", "#51392d", "#5a6672"),
}
SEASIDE: Wardrobe = {
    "man": {"tee": 5, "shirt": 3},
    "woman": {"dress": 5, "tee": 4, "shirt": 1},
    "hats": {"none": 5, "straw": 3, "cap": 2},
    "boots": 0.0,
    "tops": ("#e07a5f", "#f2cc8f", "#81b29a", "#5b9bb5", "#f4f1de", "#d9668a", "#e9b44c", "#3f7f93"),
    "trims": ("#f4efe2", "#2f4a5e", "#e8d2a0"),
    "trousers": ("#c9b48a", "#5d7f99", "#e0d6c0", "#3e556b"),
}
NEON: Wardrobe = {
    "man": {"jacket": 5, "coat": 4, "tee": 1},
    "woman": {"jacket": 5, "coat": 4, "dress": 1},
    "hats": {"none": 6, "beanie": 3, "cap": 2},
    "boots": 0.8,
    "tops": ("#252a3a", "#3b2d4f", "#1f3d4a", "#5a2440", "#4a4f5c", "#7a3b2a"),
    "trims": ("#ff4fd8", "#4ff0ff", "#ffb84f", "#9dff6a"),
    "trousers": ("#1b1f2a", "#2a2533", "#23303a"),
}
COLD: Wardrobe = {
    "man": {"coat": 5, "jacket": 5},
    "woman": {"coat": 6, "jacket": 4},
    "hats": {"beanie": 6, "none": 4},
    "boots": 1.0,
    "scarves": 0.4,
    "tops": ("#8c3b34", "#40566e", "#5b4a3c", "#4f6b5c", "#8a6b2f", "#6b4a6e", "#c9bda6"),
    "trims": ("#e9e3d6", "#d9a14c", "#33404a"),
    "trousers": ("#33363b", "#4a4338", "#2d3a52"),
}
SHOES = ("#6b4327", "#2b2522", "#8a6b4a", "#4a4f57")
HATS = {
    "straw": ("#d9bd7f", "#cfae6c"),
    "cap": ("#2f4a5e", "#8c3b34", "#3f5a45"),
    "beanie": ("#8c3b34", "#33507a", "#6f8a5b", "#d9a14c"),
}


def wardrobe(bp: EnvironmentBlueprint) -> Wardrobe:
    if bp.terrain.snow == "covered":
        return COLD
    if bp.theme == "cyberpunk":
        return NEON
    if bp.theme == "coastal" or bp.terrain.preset in ("island", "mountainous_island"):
        return SEASIDE
    if bp.theme in ("modern", "industrial"):
        return CITY
    return RURAL


def _pick(rng: random.Random, weights: dict[str, float]) -> str:
    return rng.choices(list(weights), weights=list(weights.values()))[0]


def usual_height(body: Body) -> float:
    """How tall a grown-up usually is, in metres."""
    return 1.77 if body == "man" else 1.65


def new_person(
    rng: random.Random, clothes: Wardrobe, age: Age | None = None, body: Body | None = None
) -> tuple[Person, float]:
    """Somebody, and how tall they are in metres."""
    body = body or rng.choice(("man", "woman"))
    age = age or rng.choices(("adult", "elder", "child"), weights=(70, 16, 14))[0]
    skin, lips, hairs = rng.choice(SKINS)
    man = body == "man"
    if man:
        hairstyles = {"short": 5, "tousled": 3, "curly": 2, "bald": 1.2 if age != "child" else 0}
    else:
        hairstyles = {"long": 4, "ponytail": 3, "bun": 2, "curly": 2, "short": 0.6}
    if age == "elder":
        hairstyles.pop("tousled", None)
        hairstyles.pop("ponytail", None)
        hairstyles["bald" if man else "bun"] = 4
    top = _pick(rng, clothes[body])
    hat = _pick(rng, clothes["hats"])
    beard = "none"
    if man and age != "child":
        beard = _pick(rng, {"none": 5, "full": 2.5 if age == "adult" else 4, "moustache": 1})
    jacket = rng.choice(clothes["tops"])
    build = 0.93 if age == "child" else rng.choices((0.93, 1.0, 1.1), weights=(3, 5, 2) if man else (5, 4, 1))[0]
    person = Person(
        age=age,
        body=body,
        build=build,
        hairstyle=_pick(rng, hairstyles),
        beard=beard,
        hat=hat,
        top=top,
        shoes="boots" if top != "dress" and rng.random() < clothes["boots"] else "shoes",
        carries="scarf" if rng.random() < clothes.get("scarves", 0.0) else "nothing",
        skin=skin,
        lips=lips,
        hair=rng.choice(GREY if age == "elder" else hairs),
        eyes=rng.choice(EYES),
        jacket=jacket,
        trim=rng.choice(clothes["trims"]),
        # Most shirts are plain, and the others are striped.
        shirt=jacket if top == "shirt" and rng.random() < 0.6 else "#ece4d4",
        trousers=rng.choice(clothes["trousers"]),
        boots=rng.choice(SHOES),
        hatColor=rng.choice(HATS.get(hat, ("#8a6236",))),
        face=rng.randrange(1, 1_000_000),
    )
    if age == "child":
        height = rng.uniform(1.08, 1.42)
    else:
        height = rng.gauss(usual_height(body), 0.055) - (0.05 if age == "elder" else 0.0)
    return person, round(min(1.95, max(1.0, height)), 2)


def size_of(height: float) -> list[float]:
    """The room a person takes up: shoulders, height and depth."""
    return [round(height * 0.32, 2), round(height, 2), round(height * 0.22, 2)]


def new_name(rng: random.Random, body: str, taken: set[str]) -> str:
    names = WOMEN if body == "woman" else MEN
    free = [name for name in names if name not in taken]
    if free:
        return rng.choice(free)
    return next(f"{names[0]} {number}" for number in range(2, 10_000) if f"{names[0]} {number}" not in taken)


def person_object(
    person: Person, height: float, name: str, object_id: str, position: list[float], turn: float
) -> dict[str, Any]:
    return {
        "id": object_id,
        "label": name,
        "kind": "person",
        "category": "People",
        "position": position,
        "size": size_of(height),
        "rotation_y": round(math.remainder(turn, math.tau), 3),
        "color": person.jacket,
        "accent": person.trim,
        "emissive": 0.0,
        "detail": "Person",
        "person": person.model_dump(),
    }


def on_foot(gap: float) -> bool:
    """Whether a spot this far from a road's edge is on the pavement or well off it, and not on the kerb."""
    return 0.5 < gap < 1.3 or gap > 2.3


def tree_width(tree: dict[str, Any]) -> float:
    """How wide a tree is where people stand. A pine's branches reach down to them, other crowns are overhead."""
    pine = "pine" in (tree.get("species"), (tree.get("foliage") or {}).get("species"))
    return tree["size"][0] * 0.7 if pine else min(1.6, tree["size"][0] * 0.2)


def _clear_of(objects: list[dict[str, Any]]) -> Callable[[float, float, float], bool]:
    """Whether a spot is a given distance away from everything that stands in the world."""
    solid = []
    for obj in objects:
        (x, _, z), (w, _, d) = obj["position"], obj["size"]
        if obj["kind"] == "tree":
            w = d = tree_width(obj)
        solid.append((math.hypot(w, d) / 2, layout.Rect(x, z, w, d, obj.get("rotation_y", 0.0))))
    return lambda x, z, gap: all(
        math.hypot(x - rect.x, z - rect.z) > reach + gap or rect.distance(x, z) > gap for reach, rect in solid
    )


def _spots(
    plots: list[layout.Rect],
    green: tuple[float, float, float] | None,
    streets: list[dict[str, Any]],
    site: layout.Site,
    rng: random.Random,
) -> Iterator[tuple[float, float, float]]:
    """Places where someone would stand, and the way they'd face there. It never ends."""
    streets = streets[: max(8, len(plots) * 3)]
    while True:
        chance = rng.random()
        if plots and chance < 0.34:
            house = rng.choice(plots)
            # Beside the door, never in front of it.
            along = rng.choice((-1, 1)) * max(1.6, rng.uniform(0.12, 0.3) * house.w)
            x, z = house.at(along, house.d / 2 + rng.uniform(1.2, 2.6))
            yield x, z, house.yaw + rng.uniform(-0.7, 0.7)
        elif green and chance < 0.62:
            angle, away = rng.uniform(0, math.tau), green[2] * rng.uniform(0.15, 0.8)
            yield green[0] + math.cos(angle) * away, green[1] + math.sin(angle) * away, rng.uniform(0, math.tau)
        elif streets:
            # The nearer to the middle, the busier.
            spot = streets[int(len(streets) * rng.random() ** 1.6)]
            yield (
                spot["x"] + rng.uniform(-0.6, 0.6),
                spot["z"] + rng.uniform(-0.6, 0.6),
                spot["angle"] + rng.choice((0, math.pi)),
            )
        else:
            angle, away = rng.uniform(0, math.tau), (site.reach if plots else 34) * math.sqrt(rng.random())
            yield site.x + math.cos(angle) * away, site.z + math.sin(angle) * away, rng.uniform(0, math.tau)


def settle(
    bp: EnvironmentBlueprint,
    hf: Heightfield,
    lanes: layout.Lanes,
    homes: list[layout.Rect],
    green: tuple[float, float, float] | None,
    streets: list[dict[str, Any]],
    site: layout.Site,
    standing: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Everybody the world asks for, alone or in twos and threes that talk to each other."""
    rng = random.Random(f"{bp.terrain.seed}:people")
    clothes, clear = wardrobe(bp), _clear_of(standing)
    people: list[dict[str, Any]] = []
    names: set[str] = set()
    looks: set[tuple[Any, ...]] = set()

    def open_at(x: float, z: float) -> bool:
        return (
            hf.is_land(x, z, 0.5)
            and hf.slope(x, z) < 0.45
            and on_foot(lanes.gap(x, z))
            and clear(x, z, 0.45)
            and all(math.dist((x, z), (other["position"][0], other["position"][2])) > 1.0 for other in people)
        )

    def join(x: float, z: float, turn: float, doing: Doing = "stand") -> None:
        # Nobody wears what somebody else has on, until a big crowd runs out of clothes.
        for left in reversed(range(24)):
            person, height = new_person(rng, clothes)
            worn = (person.body, person.top, person.jacket)
            look = (*worn, person.age, person.hairstyle, person.hat)
            if worn not in looks or (left < 6 and look not in looks):
                break
        looks.update((worn, look))
        person.doing = doing
        name = new_name(rng, person.body, names)
        names.add(name)
        position = [round(x, 2), round(hf.height_at(x, z), 2), round(z, 2)]
        people.append(person_object(person, height, name, f"person_{len(people) + 1:03d}", position, turn))

    # Benches are for sitting on, and some of them are taken.
    for bench in standing:
        if (bench.get("asset") or {}).get("archetype") != "bench" or len(people) >= bp.people.count * 0.4:
            continue
        if rng.random() < 0.6:
            (x, _, z), turn, room = bench["position"], bench["rotation_y"], bench["size"][0]
            seats = rng.choice(((-0.26,), (0.26,), (-0.24, 0.24))) if room > 1.7 else (0.0,)
            for at in seats:
                if len(people) < bp.people.count:
                    join(x + math.cos(turn) * at * room, z - math.sin(turn) * at * room, turn, "sit")
    spots = _spots(homes, green, streets, site, rng)
    for _ in range(bp.people.count * 60):
        left = bp.people.count - len(people)
        if left <= 0:
            break
        x, z, turn = next(spots)
        together = min(left, rng.choices((1, 2, 3), weights=(5, 4, 1))[0])
        if together == 1:
            if open_at(x, z):
                # Most of those who are alone are on their way somewhere.
                join(x, z, turn, "stroll" if rng.random() < 0.65 else "stand")
            continue
        around = [
            (x + math.sin(angle) * 0.68, z + math.cos(angle) * 0.68, angle + math.pi)
            for angle in (turn + k * math.tau / together for k in range(together))
        ]
        if all(open_at(px, pz) for px, pz, _ in around):
            for spot in around:
                join(*spot, "talk")
    return people
