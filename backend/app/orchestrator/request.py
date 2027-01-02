"""What a prompt asks for, in its own words: what to leave out, how much of it and of what kind.

Both planners use it. The rule-based one plans from it, and what the local model
plans is corrected with it, so "no buildings" and "a few benches" hold either way.
No randomness: the same prompt always gives the same answer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, NamedTuple

from app.orchestrator.signals import mentions, prepare
from app.schemas import MAX_TREES

HOMES = (
    r"houses?|homes?|cabins?|cottages?|huts?|sheds?|barns?|villas?|chalets?|lodges?|bungalows?|farmhouses?"
    r"|lighthouses?"
)
URBAN_BUILDINGS = (
    r"buildings?|skyscrapers?|towers?|structures?|blocks?|offices?|apartments?|warehouses?"
    r"|factory|factories|hangars?|shops?|stores?|stations?|labs?|laborator(?:y|ies)"
)
TREES = (
    r"trees?|forests?|woods|woodlands?|vegetation|plants?|palms?|pines?|oaks?|jungles?|greenery|foliage"
    r"|shrubs?|bush(?:es)?|scrub|groves?|orchards?|conifers?|firs?|spruces?|birch(?:es)?|maples?|willows?|poplars?"
)
PROPS = {
    "streetlight": r"street\s?-?lights?|street\s?-?lamps?|lamp\s?-?posts?|lamps?|lanterns?",
    "vehicle": r"vehicles?|cars?|trucks?|vans?|taxis?|buses|traffic",
    "neon_sign": r"neon signs?|signs?|signage",
    "billboard": r"billboards?",
    "bench": r"bench(?:es)?",
    "vending_machine": r"vending machines?|vending",
    "planter": r"planters?|flower\s?-?(?:pots?|beds?|boxes)",
    "crate": r"crates?",
    "antenna": r"antennas?|antennae|radio masts?",
    "dumpster": r"dumpsters?|trash bins?|garbage bins?",
}
PEOPLE = (
    r"people|persons?|humans?|villagers?|townspeople|townsfolk|locals|residents|inhabitants|pedestrians?|crowds?|npcs?"
    r"|soldiers?|guards?|farmers?|fishermen|merchants?|workers|children|kids|m[ae]n|wom[ae]n|tourists?|hikers?"
    r"|shoppers|characters?|families"
)
# Things people ask for that no engine here builds yet, by the name they're reported under.
NOT_BUILT = {
    "animals": r"animals?|horses?|cows?|sheep|deer|birds?|seagulls?|dogs?|cats?|wol(?:f|ves)|fish|dragons?|wildlife",
    "boats": r"boats?|ships?|yachts?|sailboats?|canoes?|ferr(?:y|ies)",
    "piers and docks": r"piers?|docks?|jett(?:y|ies)|wharf|marina",
    "bridges": r"bridges?",
    "castles": r"castles?|fortress(?:es)?|palaces?|citadels?",
    "temples and ruins": r"temples?|ruins?|pyramids?|shrines?|monuments?",
    "churches": r"church(?:es)?|cathedrals?|chapels?",
    "windmills": r"windmills?|wind turbines?|watermills?",
    "fences and walls": r"fences?|city walls?|stone walls?|gates?",
    "fountains and statues": r"fountains?|statues?|sculptures?",
    "waterfalls": r"waterfalls?|cascades?",
    "caves and tunnels": r"caves?|caverns?|tunnels?",
    "volcanoes": r"volcano(?:e?s)?|lava",
    "trains and rails": r"trains?|railways?|railroads?|trams?|monorails?",
    "aircraft": r"airplanes?|planes?|helicopters?|drones?|spaceships?|flying cars?",
    "tents and campfires": r"tents?|campfires?|campsites?",
    "market stalls": r"market stalls?|stalls?|markets?",
    "crops and fields": r"crops?|wheat(?: fields?)?|farmland|vineyards?",
    "swimming pools": r"(?:swimming )?pools?",
}

# What "no X" can leave out.
LEFT_OUT = {
    "buildings": rf"{HOMES}|{URBAN_BUILDINGS}|settlements?|village|town|city|civili[sz]ation|architecture",
    "roads": r"roads?|streets?|avenues?|highways?|paths?|trails?|tracks?",
    "trees": TREES,
    "sea": r"sea|ocean|coast(?:line)?|beach(?:es)?",
    "river": r"rivers?|streams?|creeks?|brooks?",
    "lake": r"lakes?|ponds?|lagoons?",
    "water": r"water|water bod(?:y|ies)",
    "snow": r"snow|ice",
    "gardens": r"gardens?|fences?|yards?",
    "fog": r"fog|mist|haze",
    "neon": r"neon lights?|neon",
    "props": r"props|street furniture|clutter|objects",
    "people": PEOPLE,
    "unbuilt": "|".join(NOT_BUILT.values()),
    **PROPS,
}
MADE_BY_PEOPLE = {"buildings", "roads", "props", "people", "neon", "unbuilt", "gardens", *PROPS}
# Props first: "street lights" isn't a street.
_THING = "|".join(f"(?P<{name}>{LEFT_OUT[name]})" for name in (*PROPS, *(key for key in LEFT_OUT if key not in PROPS)))
_NEGATION = re.compile(
    r"\b(?P<word>no|without|zero|not any|free (?:of|from)|devoid of"
    r"|(?:do not|don't|dont) (?:add|include|put|want|place)|never any|exclude|excluding|minus|avoid)\s+"
)
_ITEM = re.compile(
    rf"(?:any\s+|the\s+|a\s+|an\s+|visible\s+|other\s+|more\s+)*(?P<adjectives>(?:[a-z][\w-]*\s+){{0,2}}?)(?:{_THING})\b"
)
_JOIN = re.compile(r"\s*(?P<join>,\s*(?:or|nor|and)\b|,|\bor\b|\bnor\b|\band\b|/|&)\s*(?:no\s+|without\s+)?")
_EMPTY_OF_PEOPLE = r"uninhabited|unpopulated|untouched|pristine|unspoil(?:ed|t)|virgin"

_FEW = (
    r"a few|few|some|several|a handful of|handful of|a couple of|couple of|occasional|scattered"
    r"|sparse|sparsely|light"
)
_MANY = (
    r"many|lots of|a lot of|plenty of|countless|hundreds of|dense|densely|thick|lush|deep|heavy|heavily|vast"
    r"|packed|crowded|busy|rows of|full of|lined with|tightly packed|abundant"
)
_WORD = r"(?:[a-z][\w'-]*\s+)"


@dataclass(frozen=True)
class Request:
    """A prompt with what it rules out taken away from what it asks for."""

    text: str
    """The prepared prompt without its "no ..." parts, so a word in it is a wish."""

    left_out: frozenset[str] = field(default_factory=frozenset)

    def leaves_out(self, *names: str) -> bool:
        return any(name in self.left_out for name in names)


def read_request(prompt: str) -> Request:
    text = prepare(prompt)
    left_out: set[str] = set()
    kept: list[str] = []
    position = 0
    for negation in _NEGATION.finditer(text):
        if negation.start() < position:
            continue
        end, names = _negated_items(text, negation.end(), negation.group("word"))
        if names:
            left_out |= names
            kept.append(text[position : negation.start()])
            position = end
    kept.append(text[position:])
    positive = " ".join("".join(kept).split())
    for name, pattern in (("trees", r"treeless"), ("roads", r"roadless"), ("vehicle", r"car-free|traffic-free")):
        if mentions(positive, pattern):
            left_out.add(name)
    if mentions(positive, _EMPTY_OF_PEOPLE):
        left_out |= {"buildings", "roads", "vehicle", "streetlight", "people"}
    settled = r"(?:towns?|city|cities|villages?|streets?)"
    if mentions(positive, rf"abandoned|deserted|lifeless|(?:ghost|empty) {settled}"):
        left_out.add("people")
    left_out.discard("unbuilt")  # leaving it out needs no work
    if "water" in left_out:
        left_out |= {"sea", "river", "lake"}
    if "props" in left_out:
        left_out |= set(PROPS)
    return Request(positive, frozenset(left_out))


def _negated_items(text: str, position: int, word: str) -> tuple[int, set[str]]:
    """The things listed after a "no", and where the list ends.

    "no roads, cars or houses" rules out all three. In "no buildings, palm trees and a
    lake" only the first is ruled out: without an "or", a list goes on only over bare
    names of things that people make.
    """
    names: set[str] = set()
    clause = re.split(r"[.;:!?\n]|\b(?:but|with|plus|just|only)\b", text[position:], maxsplit=1)[0]
    closes_with_or = re.search(r"\b(?:or|nor)\b", clause) is not None
    at = 0
    join = ""
    while item := _ITEM.match(clause, at):
        name = next(key for key in LEFT_OUT if item.group(key))
        if names:
            bare = not item.group("adjectives") and not re.match(r"(?:a|an|the)\s", clause[at:])
            joined_by_or = "or" in join.split() or "nor" in join.split()
            same_list = closes_with_or and re.search(r"\b(?:or|nor)\b", clause[at:]) and "and" not in join
            if not (joined_by_or or same_list or (bare and (word == "without" or name in MADE_BY_PEOPLE))):
                break
        names.add(name)
        end = item.end()
        separator = _JOIN.match(clause, end)
        at = end
        if separator is None:
            break
        join = separator.group("join")
        next_at = separator.end()
        if _ITEM.match(clause, next_at) is None:
            break
        at = next_at
    else:
        end = at
    return position + (end if names else 0), names


def how_many(text: str, words: str, *, few: int, many: int, plain: int) -> int | None:
    """How many of ``words`` a prepared text asks for, or None when it doesn't mention them.

    A number wins, then a word such as "a few" or "dense", then ``plain``.
    """
    numbered = re.search(rf"\b(\d{{1,3}})\s+{_WORD}{{0,4}}?(?:{words})\b(?!-)", text)
    if numbered and 0 < int(numbered.group(1)) <= 400:
        return int(numbered.group(1))
    labelled = re.search(rf"\b(?:{words})\s*[:=]\s*(\d{{1,3}})\b", text)
    if labelled and int(labelled.group(1)) <= 400:
        return int(labelled.group(1))
    if re.search(rf"\b(?:{_FEW})\s+{_WORD}{{0,2}}?(?:{words})\b", text):
        return few
    if re.search(rf"\b(?:{_MANY})\s+(?:with\s+)?{_WORD}{{0,2}}?(?:{words})\b", text):
        return many
    one = re.search(rf"\b(?:a|an|single)\s+{_WORD}{{0,3}}?(?:{words})\b", text)
    if one and not one.group(0).endswith("s"):
        return 1
    return plain if mentions(text, words) else None


# How many of a prop "benches" or "a few benches" means, and how many "lots of benches".
PROP_AMOUNTS = {
    "streetlight": (24, 6, 60),
    "vehicle": (8, 3, 24),
    "neon_sign": (8, 3, 24),
    "billboard": (4, 2, 10),
    "bench": (8, 3, 20),
    "vending_machine": (4, 2, 12),
    "planter": (10, 4, 24),
    "crate": (10, 4, 30),
    "antenna": (2, 2, 8),
    "dumpster": (4, 2, 10),
}


_BUILDING_MENTION = re.compile(
    rf"\b(?P<count>\d{{1,3}}|a|an|single)\s+(?:[a-z][\w'-]*\s+){{0,4}}"
    rf"(?P<noun>(?P<home>{HOMES})|{URBAN_BUILDINGS})\b"
)


def _building_mentions(text: str) -> tuple[int, int, int]:
    """Buildings a prepared prompt asks for: (counted with a number, named once, homes among them).

    "6 timber cabins and a research station" is (6, 1, 6): a number counts what it
    names, and "a"/"an" counts one building only when the noun is singular.
    """
    numbered = single = homes = 0
    for match in _BUILDING_MENTION.finditer(text):
        noun = match.group("noun")
        plural = noun.endswith("s") and not noun.endswith("ss")
        if match.group("count").isdigit():
            value = int(match.group("count"))
            if not 0 < value <= 400:
                continue
            numbered += value
        elif plural:
            continue
        else:
            value = 1
            single += 1
        if match.group("home"):
            homes += value
    return numbered, single, homes


class BuildingCount(NamedTuple):
    count: int
    homely: bool


def building_count(wish: Request, theme: str) -> BuildingCount:
    """How many buildings to place, and whether they're small homes instead of tall blocks."""
    if wish.leaves_out("buildings"):
        return BuildingCount(0, False)
    text = wish.text
    default = {
        "cyberpunk": 18, "modern": 18, "industrial": 12, "coastal": 0, "fantasy": 6, "post_apocalyptic": 4,
    }.get(theme, 0)
    village = mentions(text, r"villages?|hamlets?|settlements?")
    town = mentions(text, r"towns?")
    if theme == "coastal" and mentions(text, r"city|cities|resorts?|ports?|harbou?rs?|waterfront"):
        default = 12
    if village or town:
        default = max(default, 10 if village else 14)
    numbered, single, homes = _building_mentions(text)
    if numbered:
        # A number the prompt gives wins over the theme or village default.
        count = numbered + single
    else:
        plural_homes = how_many(text, HOMES, few=4, many=20, plain=6)
        plural_blocks = how_many(text, URBAN_BUILDINGS, few=4, many=30, plain=max(default, 8))
        asked = [n for n in (plural_homes, plural_blocks) if n is not None and n > 1]
        count = max(asked) if asked and (not default or max(asked) != 8) else max(default, single)
        if plural_homes and plural_homes > 1:
            homes += plural_homes
        count = max(count, single)
    homely = (
        count > 0
        and (homes * 2 >= count or (village and not numbered))
        and theme not in ("cyberpunk", "industrial")
    )
    return BuildingCount(min(60, count), homely)


def on_land(trees: int, size_m: float) -> int:
    """As many trees as make a land of this size look the way that many do on 800 m."""
    return min(MAX_TREES, round(trees * max(1.0, size_m / 900) ** 2))


def trees_after(count: int, prompt: str, was_m: float, now_m: float) -> int:
    """How many trees a plan needs once its land gets another size, unless the prompt says a number."""
    asked = how_many(read_request(prompt).text, TREES, few=-1, many=-1, plain=0)
    if not count or (asked and asked > 1):
        return count
    usual = count / max(1.0, was_m / 900) ** 2
    if now_m >= was_m:
        return on_land(round(usual), now_m)
    return max(min(count, 12), round(count * (now_m / was_m) ** 2))


def tree_count(request: Request, default: int, size_m: float = 800.0) -> int:
    """How many trees to plant. The default is for a place of 800 m whose prompt doesn't say."""
    default, dense, sparse = on_land(default, size_m), on_land(DENSE_TREES, size_m), on_land(SPARSE_TREES, size_m)
    if request.leaves_out("trees"):
        return 0
    if mentions(request.text, r"densely (?:forested|wooded)|heavily (?:forested|wooded)|overgrown"):
        return dense
    if mentions(request.text, r"sparsely (?:forested|wooded)|barren"):
        return sparse
    few = sparse if mentions(request.text, r"sparse|sparsely|scattered|light") else A_FEW_TREES
    asked = how_many(request.text, TREES, few=few, many=dense, plain=default)
    if asked == 1 and mentions(request.text, r"forests?|woods|woodlands?|jungles?|groves?|orchards?"):
        return max(default, on_land(A_FOREST, size_m))  # "a forest" is one forest, not one tree
    return default if asked is None else asked


def river_count(wish: Request) -> int | None:
    """How many rivers a prompt asks for, or None when it names none."""
    asked = how_many(wish.text, r"rivers|streams|creeks|brooks", few=2, many=4, plain=3)
    if asked is None and mentions(wish.text, r"rivers?|stream|creek|brook|riverside|riverbank"):
        return 1
    return min(5, asked) if asked else None


def _people_named(wish: Request, plain: int) -> int | None:
    """How many people a prompt names. In "8 cabins and a guard" the number counts the cabins."""
    text = re.sub(r"\b(?:and|with|plus)\b", ";", wish.text)
    asked = how_many(text, PEOPLE, few=5, many=40, plain=plain)
    return max(40, asked or 0) if mentions(text, r"crowds?|crowded|bustling") else asked


def people_count(wish: Request, theme: str, buildings: int, homely: bool) -> int:
    """How many people live there. A village or a town has some, unless the prompt rules them out."""
    if wish.leaves_out("people"):
        return 0
    home = 0
    if buildings and theme != "post_apocalyptic":
        home = max(6, min(18, buildings + 4)) if homely else max(6, min(24, round(buildings * 1.2)))
    asked = _people_named(wish, max(10, home))
    if asked is None:
        return home
    # "A village with a guard" has its other people too. "20 people" is exactly twenty.
    return max(home, asked) if asked == 1 else min(MOST_PEOPLE, asked)


MOST_PEOPLE = 60
A_FEW_TREES = 8
SPARSE_TREES = 45
DENSE_TREES = 900
A_FOREST = 480

_SPECIES = (
    ("palm", r"palms?(?: trees?)?|coconut"),
    ("broadleaf", r"broadleaf|broadleaved|deciduous|leafy|maples?|beech(?:es)?|elms?|oak|birch|willow|poplar"),
    ("pine", r"pines?|firs?|spruces?|conifers?|coniferous|evergreens?|redwoods?|larch(?:es)?"),
    ("dead", r"dead trees?|bare trees?|burnt|burned|withered|leafless"),
    ("dry", r"dry (?:vegetation|plants?|shrubs?|scrub|bush(?:es)?|brush|grass(?:es)?)|cact(?:us|i|uses)"
            r"|desert (?:plants?|scrub)|scrub|sagebrush|tumbleweeds?|shrubs?"),
)


_WOOD = r"(?:trees|forests?|woods?|woodlands?|groves?|rows?|alleys?|avenues?)"
# Words that make a whole wood of one kind. "An old oak" is one tree, and others stand around it.
_ONE_KIND = (
    ("oak", rf"oaks|oak {_WOOD}"), ("birch", rf"birches|birch {_WOOD}"), ("willow", rf"willows|willow {_WOOD}"),
    ("poplar", rf"poplars|poplar {_WOOD}"), ("apple", r"(?:apple|fruit|cherry|pear) trees|orchards?"),
)
_OTHER_LEAVES = r"broadleaf|broadleaved|deciduous|leafy|maples?|beech(?:es)?|elms?"


def _species_named(text: str) -> list[str]:
    """The trees that a prompt names. Several broad-leaved ones are a wood of all that grow there."""
    kinds = [kind for kind, words in _ONE_KIND if mentions(text, words)]
    named = [species for species, words in _SPECIES if mentions(text, words) and not (species == "broadleaf" and kinds)]
    if len(kinds) == 1 and not mentions(text, _OTHER_LEAVES):
        return [*named, *kinds]
    return ["broadleaf", *named] if kinds else named


def tree_species(request: Request, theme: str) -> str | None:
    """The kind of tree a prompt names, or the one its climate calls for. None when it doesn't say."""
    named = _species_named(request.text)
    if len(named) == 1:
        return named[0]
    if named:
        return "mixed"
    text = request.text
    if theme == "post_apocalyptic":
        return "dead"
    if mentions(text, r"deserts?|arid|dunes?|sahara|badlands"):
        return "dry"
    if mentions(text, r"tropical|tropics|jungles?|beach(?:es)?|caribbean|polynesian"):
        return "palm"
    if mentions(text, r"alpine|mountains?|mountainous|nordic|taiga|snow(?:y|-capped|-covered)?|winter"):
        return "pine"
    if mentions(text, r"islands?|isles?"):
        return "palm"
    return None


def snow_cover(request: Request) -> str:
    """"peaks" when the prompt asks for snow on the heights, "covered" for a winter land, else "auto"."""
    if request.leaves_out("snow"):
        return "none"
    if mentions(request.text, r"snow-?\s?capped|snowy (?:peaks?|mountains?|summits?)|glaciers?|glacial"
                              r"|snow on the (?:peaks?|ridges?|summits?)"):
        return "peaks"
    if mentions(request.text, r"snow-?\s?covered|snowy|snow|winter|frozen|arctic|icy|tundra"):
        return "covered"
    return "auto"


def not_built(request: Request) -> list[str]:
    """What the prompt asks for that no engine builds yet, so the person can be told."""
    asked = [name for name, words in NOT_BUILT.items() if mentions(request.text, words)]
    # One bridge is laid once the land is there (services/wishes.py). Several at once are not.
    one = re.search(r"\b(?:an?|one) (?:[\w-]+ ){0,5}?(?:foot)?bridge\b", request.text, re.I)
    return [name for name in asked if name != "bridges" or not one]


def hold_plan_to(plan: dict[str, Any], wish: Request) -> list[str]:
    """Change a plan where it breaks something the prompt says outright. Returns a note per change.

    The local model writes the plan. It keeps every choice the prompt leaves open.
    """
    notes: list[str] = []

    def change(section: dict[str, Any], key: str, value: Any, why: str) -> None:
        if section.get(key) != value:
            section[key] = value
            notes.append(f"{why}, as the prompt asks")

    buildings, roads, trees, water = plan["buildings"], plan["roads"], plan["vegetation"], plan["water"]
    if wish.leaves_out("buildings"):
        change(buildings, "count", 0, "buildings: left out")
    else:
        numbered, single, _ = _building_mentions(wish.text)
        if numbered and numbered + single <= 60:
            change(buildings, "count", numbered + single, f"buildings: set to {numbered + single}")
    if wish.leaves_out("gardens"):
        change(buildings, "gardens", False, "gardens: left out")
    if wish.leaves_out("roads"):
        change(roads, "network", "none", "roads: left out")
        roads["main_roads"] = 0

    if wish.leaves_out("trees"):
        change(trees, "count", 0, "vegetation: left out")
    else:
        size = plan["terrain"]["size_m"]
        dense = on_land(DENSE_TREES, size)
        amount = how_many(wish.text, TREES, few=-1, many=DENSE_TREES, plain=0)
        if amount == -1:
            most = tree_count(wish, SPARSE_TREES, size)
            if trees["count"] > most:
                change(trees, "count", most, f"vegetation: thinned to {most}")
        elif amount == DENSE_TREES:
            if trees["count"] < dense * 0.55:
                change(trees, "count", dense, f"vegetation: thickened to {dense}")
        elif amount and amount > 1:
            change(trees, "count", amount, f"vegetation: set to {amount}")
        elif trees["count"] and size > 1000 and on_land(trees["count"], size) > trees["count"]:
            # The model thinks of a usual world, and that many are lost on a big one.
            more = on_land(trees["count"], size)
            change(trees, "count", more, f"vegetation: {more} for a land this big")
        named = _species_named(wish.text)
        if len(named) == 1:
            change(trees, "species", named[0], f"vegetation: {named[0]}")

    people = plan["people"]
    if wish.leaves_out("people"):
        change(people, "count", 0, "people: left out")
    else:
        asked = _people_named(wish, 0)
        if asked and asked > 1:
            change(people, "count", min(MOST_PEOPLE, asked), f"people: set to {min(MOST_PEOPLE, asked)}")

    counts = {prop["kind"]: prop["count"] for prop in plan["props"]}
    for kind, words in PROPS.items():
        if wish.leaves_out(kind):
            if counts.pop(kind, 0):
                notes.append(f"props: {kind.replace('_', ' ')} left out, as the prompt asks")
            continue
        plain, few, many = PROP_AMOUNTS[kind]
        asked = how_many(wish.text, words, few=few, many=many, plain=plain)
        exact = re.search(rf"\b\d{{1,3}}\s+{_WORD}{{0,4}}?(?:{words})\b", wish.text)
        if asked and (kind not in counts or (exact and counts[kind] != asked)):
            counts[kind] = min(120, asked)
            notes.append(f"props: {asked} {kind.replace('_', ' ')} added, as the prompt asks")
    plan["props"] = [{"kind": kind, "count": count} for kind, count in counts.items()][:10]

    for body in ("sea", "river", "lake"):
        if wish.leaves_out(body):
            change(water, body, False, f"water: {body} left out")
    count = river_count(wish)
    if count and water["river"]:
        change(water, "river_count", count, f"water: {count} river" + "s" * (count > 1))
    if wish.leaves_out("neon"):
        change(plan["lighting"], "neon", False, "lighting: neon left out")
    snow = snow_cover(wish)
    if snow != "auto":
        change(plan["terrain"], "snow", snow, f"terrain: snow set to {snow}")
    return notes
