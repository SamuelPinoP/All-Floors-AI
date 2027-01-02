"""Sentences about creatures: which one they name, and what's unusual about it (#442).

"A knight made of rusted iron", "three wolves with red eyes", "give the ogre a helmet with horns". Read exactly, with or
without the local AI.
"""

from __future__ import annotations

import colorsys
import re
from typing import Any, NamedTuple

from app.engines.creatures import KINDS

# fmt: off
COLORS = {
    "red": "#8f2a1f", "crimson": "#7a1420", "scarlet": "#a82a1c", "blue": "#2f5c8c", "navy": "#1d2f52", "green": "#4b7a36",
    "emerald": "#1f7a52", "white": "#e9e7e1", "black": "#1f1e21", "grey": "#7d7e80", "gray": "#7d7e80", "brown": "#5f4029",
    "golden": "#b38a35", "gold": "#b38a35", "silver": "#aeb4ba", "purple": "#5b3b7a", "violet": "#5b3b7a", "pink": "#c98a98",
    "orange": "#b8622a", "yellow": "#c9a63c", "turquoise": "#2f8f8a", "teal": "#1f6f6c", "cyan": "#3a9fb5", "beige": "#c9b794",
    "tan": "#b0915f", "ivory": "#e4dcc4", "bronze": "#8f6a35", "copper": "#a05c34", "olive": "#6b6b34", "maroon": "#5c1a1c",
}
# What shines in an eye, which is brighter than a coat.
_LIGHTS = {"red": "#ff3a26", "crimson": "#ff2a3a", "blue": "#4ba8ff", "green": "#5dff6a", "yellow": "#ffd93a", "golden": "#ffc23a",
           "gold": "#ffc23a", "orange": "#ff8a2a", "white": "#f2f6ff", "purple": "#b06bff", "violet": "#b06bff",
           "pink": "#ff7ad1", "cyan": "#4de3ff", "turquoise": "#5affe0", "black": "#0a0a0c"}
_COLOR = rf"(?:(?P<{{0}}shade>dark|deep|light|pale|bright)[\s-]+)?(?P<{{0}}color>{'|'.join(COLORS)})"
_WOVEN = r"(?:,\s*|\s+(?:and|with|has|having|have|who|that|which|is|are|a|an|the|its|his|her|their|some|two|of|in|wearing|carrying|holding|wielding|armed)\b)*\s*"
# Not one a game would mean by these words alone: somebody has to say that it's a monster.
_TAME = (r"dogs?|cats?|cows?|birds?|pigs?|hogs?|sheep|goats?|mouse|mice|machines?|giants?|insects?|bugs?|ox(?:en)?|walkers?|crows?"
         r"|owls?|ravens?|deers?|jell(?:y|ies)|puddings?|paladins?|ents?|cyborgs?|hounds?|falcons?|hawks?|knights?")
_WILD = (r"giant|huge|evil|angry|wild|mad|enem(?:y|ies)|monsters?|hostile|dangerous|attacks?|hunts?|chases?|fights?|bites?|kills?"
         r"|charges?|hits?|hurts?|guards?\s+the|comes?\s+(?:at|after)|boss|demonic|undead|mutant|killer|strikes?|circles?|throws?|breathes?|casts?|feral|rabid")
# What's made of something: its coat, its color, and more about it.
_MADE_OF: tuple[tuple[str, dict[str, Any], str | None], ...] = (
    (r"(?P<rust>rust(?:y|ed|ing)\s+)?(?:iron|metal|steel)", {"coat": "metal"}, "#8d9094"),
    (r"(?:solid\s+|pure\s+)?gold", {"coat": "metal", "rust": 0.0}, "#c79a3a"), (r"silver|chrome", {"coat": "metal", "rust": 0.0}, "#b9c0c6"),
    (r"bronze|brass|copper", {"coat": "metal", "rust": 0.2}, "#9a6c36"),
    (r"(?:stones?|rocks?|granite|marble|cobblestones?)", {"coat": "stone"}, "#85878a"),
    (r"(?:lava|magma|embers?|burning\s+coal|coal)", {"coat": "stone", "eyes": "glow", "iris": "#ff7a1c"}, "#2b2321"),
    (r"(?:wood|bark|trees?|branches|roots)", {"coat": "bark"}, "#5a4733"), (r"bones?", {"coat": "bone"}, "#c5baa2"),
    (r"(?:ice|crystals?|glass|diamonds?)", {"coat": "ice"}, "#a7c4da"),
    (r"(?:slime|jelly|goo|water|acid)", {"coat": "jelly"}, None),
    (r"(?:shadows?|darkness|smoke|night)", {"coat": "hide", "eyes": "glow", "iris": "#c04bff"}, "#141318"),
    (r"(?:mud|clay|dirt|sand)", {"coat": "hide"}, "#7a5f43"), (r"(?:snow|fur)", {"coat": "fur"}, None),
)
# A word before its name that says what it's full of: its look, its color, how it fights.
ELEMENTS: dict[str, tuple[str, dict[str, Any], str | None, dict[str, Any]]] = {
    "ice": (r"ice|icy|frost(?:y|ed)?|frozen|arctic|snow|winter", {"eyes": "glow", "iris": "#8fe6ff", "belly": "#e2eef5", "marks": "#4b6b86"},
            "#a7c4da", {"tough": ["ice"], "weak": ["fire"], "attack": {"how": "cast", "element": "ice", "count": 5}}),
    "fire": (r"fire|fiery|flam(?:e|ing)|lava|magma|burning|infernal|ember", {"eyes": "glow", "iris": "#ff8a1c", "belly": "#8a3216", "marks": "#0f0b0a"},
             "#33201b", {"tough": ["fire"], "weak": ["ice"], "attack": {"how": "cast", "element": "fire", "count": 2}}),
    "lightning": (r"storm|lightning|thunder|electric", {"eyes": "glow", "iris": "#bda2ff", "belly": "#8d96b0", "marks": "#14161f"},
                  "#39425a", {"tough": ["lightning"], "attack": {"how": "cast", "element": "lightning"}}),
    "shadow": (r"shadow(?:y)?|dark|cursed|void|nightmare|corrupted", {"eyes": "glow", "iris": "#ff3a2a", "belly": "#2a2830", "marks": "#08080a"}, "#19181d", {}),
    "poison": (r"poison(?:ous)?|venomous|toxic|acid", {"eyes": "glow", "iris": "#b6ff3a", "belly": "#a9b45a", "marks": "#1e2a10"}, "#4d6a26", {}),
    "undead": (r"undead|zombie|rotten|rotting|decaying", {"pattern": "patches", "eyes": "glow", "iris": "#c8ffb0", "belly": "#a3a98e", "marks": "#4a2b26"}, "#6f7a64", {"hears": 16.0}),
}
_WEAPONS = (("sword", r"(?:great|long|broad)?swords?|blades?|katanas?|sabers?"), ("axe", r"(?:battle[\s-]?)?axes?|hatchets?"),
            ("hammer", r"(?:war\s?)?hammers?|maces?|mauls?"), ("club", r"clubs?|maces?|bats?\s+of\s+wood|logs?"),
            ("spear", r"spears?|lances?|pikes?|halberds?|tridents?|pitchforks?"), ("dagger", r"daggers?|kni(?:fe|ves)"),
            ("bow", r"(?:cross|long)?bows?(?:\s+and\s+arrows?)?"), ("staff", r"staffs?|staves|wands?|(?:magic\s+)?sticks?"),
            ("scythe", r"scythes?|sickles?"))
_BIG = r"(?:huge|giant|enormous|massive|great|big|large|long)"
_SMALL = r"(?:small|little|tiny|short|stubby)"
_HORNS = (("ram", r"(?:curled|curling|ram(?:'s)?|spiral)\s+horns?"), ("antlers", r"antlers?"), ("nose", r"(?:a\s+)?horn\s+on\s+(?:its|his|her|their)\s+(?:nose|snout)|rhino\s+horns?"),
          ("crown", r"crowns?(?:\s+of\s+horns)?"), ("long", r"(?:long|straight)\s+horns?"), ("curved", r"(?:curved|bull(?:'s)?|devil|demon)\s+horns?|horn(?:s|ed)?"))
_WITHOUT = r"(?:without|no|lacking|remove|take\s+(?:off|away)|lose|loses|drop)\s+(?:(?:any|its|his|her|their|the|a|an)\s+)?"
_PARTS = (  # What can be longer, larger or gone.
    ("tail", r"tails?", 1.6, 0.5), ("legs", r"legs?", 1.3, 0.72), ("arms", r"arms?", 1.3, 0.75), ("neck", r"necks?", 1.6, 0.7),
    ("head", r"heads?", 1.35, 0.72), ("hair", r"hair|fur|manes?", 1.7, 0.45), ("horn_size", r"horns?|antlers?", 1.6, 0.6),
    ("wing_size", r"wings?", 1.35, 0.7),
)
# fmt: on


def full_of(element: str, form: str) -> dict[str, Any]:
    """How one looks that's full of something. A hard skin is ice all through, where fur and scales only take its color."""
    look = ELEMENTS[element][1]
    return {**look, "coat": "ice", "spikes": "spikes"} if element == "ice" and form == "bug" else look


class Named(NamedTuple):
    """A creature that a sentence names."""

    kind: str
    # As they called it, for one of them.
    name: str
    start: int
    end: int
    many: bool


def _all(words: str) -> re.Pattern[str]:
    return re.compile(rf"\b(?:{words})\b", re.I)


_SAID = [(name, _all(kind.said)) for name, kind in KINDS.items()]


def named(text: str) -> Named | None:
    """The creature in some words: the longest name, and of two as long the last one, as in "spider wolf"."""
    best: tuple[int, int, str, re.Match[str]] | None = None
    for name, said in _SAID:
        for found in said.finditer(text):
            # "A ring of bones" and "the bear's cave" are about something else.
            if text[found.end() : found.end() + 2] in ("'s", "’s"):
                continue
            key = (len(found[0]), found.start(), name, found)
            if best is None or key[:2] > best[:2]:
                best = key
    if best is None:
        return None
    _, _, name, found = best
    if re.fullmatch(_TAME, found[0], re.I) and not re.search(rf"\b(?:{_WILD})\b", text, re.I):
        return None
    word = found[0]
    one, many = single(word)
    return Named(name, one, found.start(), found.end(), many)


def any_kind(word: str) -> str | None:
    """A word that names a creature by itself, also a tame one. None when it names none."""
    return word.casefold() if any(re.fullmatch(said.pattern, word, re.I) for _, said in _SAID) else None


def single(word: str) -> tuple[str, bool]:
    """One of them, and whether the word meant more."""
    low = word.casefold()
    for ending, one in (
        ("wolves", "wolf"),
        ("men", "man"),
        ("mice", "mouse"),
        ("oxen", "ox"),
        ("mummies", "mummy"),
        ("foxes", "fox"),
        ("liches", "lich"),
        ("phoenixes", "phoenix"),
        ("sasquatches", "sasquatch"),
        ("oozes", "ooze"),
        ("jellies", "jelly"),
        ("grizzlies", "grizzly"),
        ("cyclopses", "cyclops"),
        ("cockroaches", "cockroach"),
        ("buffaloes", "buffalo"),
    ):
        if low.endswith(ending):
            return word[: len(word) - len(ending)] + one, True
    plain = low.endswith("s") and not low.endswith(("ss", "us", "ibex", "cyclops", "walking dead"))
    return (word[:-1], True) if plain else (word, low in ("undead", "sheep", "bison", "moose") and False)


def toned(color: str, shade: str | None) -> str:
    if not shade:
        return color
    hue, light, full = colorsys.rgb_to_hls(*(int(color[at : at + 2], 16) / 255 for at in (1, 3, 5)))
    shade = shade.casefold()
    light = (
        light * 0.58
        if shade in ("dark", "deep")
        else min(0.92, light * 1.25 + 0.06)
        if shade == "bright"
        else light + (1 - light) * 0.45
    )
    return "#" + "".join(
        f"{round(part * 255):02x}"
        for part in colorsys.hls_to_rgb(hue, light, min(1.0, full * (1.25 if shade == "bright" else 1)))
    )


def _painted(found: re.Match[str], tag: str = "", palette: dict[str, str] = COLORS) -> str:
    name = found[f"{tag}color"].casefold()
    return toned(palette.get(name, COLORS[name]), found[f"{tag}shade"])


class Seen(NamedTuple):
    """What some words say about a creature's looks, and the words that are left."""

    look: dict[str, Any]
    color: str | None
    # What comes with being full of ice or fire, under the names of an enemy's part, and `attack` for one more attack.
    foe: dict[str, Any]
    left: str


def looks(words: str, form: str = "beast") -> Seen:
    """Reads the looks out of some words."""
    look: dict[str, Any] = {}
    color: str | None = None
    foe: dict[str, Any] = {}
    text = f" {re.sub(r'armour', 'armor', words, flags=re.I)} "

    def take(pattern: str) -> re.Match[str] | None:
        nonlocal text
        found = re.search(rf"(?:{pattern})(?![\w-])", text, re.I)
        if found:
            text = f"{text[: found.start()]} {text[found.end() :]}"
        return found

    paint = _COLOR.format("")
    # What isn't there comes first: "without horns" has the word horns in it.
    for name, said, bare, value in (
        ("horns", r"horns?|antlers?", "hornless", "none"),
        ("wings", r"wings?", "wingless", "none"),
        ("spikes", r"spikes?|spines?|plates|ridges?", None, "none"),
        ("shield", r"shields?", None, False),
        ("armor", r"armor|helmets?|pauldrons?", "unarmored", 0.0),
        ("tail", r"tails?", "tailless", 0.0),
        ("hair", r"hair|fur", "hairless|bald", 0.0),
        ("weapon", "weapons?|" + "|".join(said for _, said in _WEAPONS), "unarmed", "none"),
    ):
        if take((rf"\b(?:{bare})|" if bare else "") + rf"\b{_WITHOUT}(?:{said})"):
            look[name] = value
    unsaid: list[str] = []
    # A color right before a part of it is that part's, and not the color of all of it. Some parts have none of their own.
    for name, said in (
        ("horn_color", r"horns?|antlers?|claws?|talons?"),
        ("wing_color", r"wings?"),
        (
            "",
            r"tails?|manes?|hair|teeth|fangs?|heads?|legs?|arms?|feet|paws?|ears?|spikes?|spines?|plates|noses?|tusks?",
        ),
    ):
        if found := re.search(rf"\b{paint}\s+(?=(?:\w+\s+)?(?P<part>{said})\b)", text, re.I):
            text = f"{text[: found.start()]} {text[found.end() :]}"
            if name:
                look[name] = _painted(found)
                text = re.sub(r"\b(?:claws?|talons?)\b", " ", text, flags=re.I)
            else:
                unsaid.append(f"{found['color']}-{found['part']}")
    # Eyes.
    if found := take(
        rf"\b(?:(?P<lit>glowing|shining|burning|bright)\s+)?{paint}\s+(?:(?P<lit2>glowing|shining|burning)\s+)?eyes?"
    ):
        look["iris"] = _painted(found, palette={**COLORS, **_LIGHTS})
        look["eyes"] = (
            "glow"
            if found["lit"]
            or found["lit2"]
            or found["color"].casefold() in _LIGHTS
            and found["color"].casefold() != "black"
            else "calm"
        )
    elif found := take(rf"\beyes?\s+(?:that\s+|which\s+)?(?:(?P<lit>glow|shine|burn)\w*\s+)?(?:in\s+)?{paint}"):
        look["iris"], look["eyes"] = _painted(found, palette={**COLORS, **_LIGHTS}), "glow"
    elif take(r"\b(?:glowing|shining|burning)\s+eyes?|\beyes?\s+(?:that\s+)?(?:glow|shine|burn)\w*"):
        look["eyes"] = "glow"
    # Marks and belly, with their colors.
    for pattern, said in (
        ("stripes", r"strip(?:es?|ed)"),
        ("spots", r"spot(?:s|ted)|dots"),
        ("patches", r"patch(?:es|ed|y)|blotch(?:es|ed)"),
    ):
        if found := take(rf"\b(?:{paint}[\s-]+)?{said}"):
            look["pattern"] = pattern
            if found["color"]:
                look["marks"] = _painted(found)
    if found := take(rf"\b{paint}\s+(?:bell(?:y|ies)|chests?|stomachs?|undersides?)"):
        look["belly"] = _painted(found)
    # Wings, horns, spikes.
    if take(r"\b(?:(?:feather(?:ed|y)?|bird(?:'s)?|angel(?:'s)?|eagle(?:'s)?|white)\s+wings?)"):
        look["wings"] = "feathers"
    elif take(r"\b(?:(?:bat(?:'s)?|leather(?:y)?|dragon(?:'s)?|demon(?:'s)?|devil(?:'s)?)\s+)wings?"):
        look["wings"] = "skin"
    if found := re.search(rf"\b(?:(?P<big>{_BIG})|(?P<small>{_SMALL}))\s+wings?\b", text, re.I):
        look["wing_size"] = 1.35 if found["big"] else 0.7
        text = f"{text[: found.start()]} wings {text[found.end() :]}"
    if "wings" not in look and take(r"\b(?:winged|wings?)"):
        look["wings"] = "skin"
    if found := re.search(
        rf"\b(?:(?P<big>{_BIG})|(?P<small>{_SMALL}))\s+(?=(?:\w+\s+)?(?:horns?|antlers?)\b)", text, re.I
    ):
        if not re.match(r"long\s+horns?", text[found.start() :], re.I):
            look["horn_size"] = 1.6 if found["big"] else 0.65
            text = f"{text[: found.start()]} {text[found.end() :]}"
    if "horns" not in look:
        for kind, said in _HORNS:
            if take(rf"\b(?:{said})"):
                look["horns"] = kind
                break
    if "spikes" not in look:
        if take(
            r"\b(?:spik(?:es?|y|ed)|spin(?:es?|y)|thorns?|thorny)(?:\s+(?:on|along|down)\s+(?:its|his|her|their|the)\s+backs?)?"
        ):
            look["spikes"] = "spikes"
        elif take(
            r"\b(?:plates|plated)(?:\s+(?:on|along|down)\s+(?:its|his|her|their|the)\s+backs?)?|\bdorsal\s+fins?"
        ):
            look["spikes"] = "plates"
    # What it's made of or covered in. "Made of" first, because iron may also be what its armor is.
    for said, own, tone in _MADE_OF:
        cover = {"stones?": "stony|rocky", "wood": "wooden", "bones?": "skeletal|bony", "ice": "crystal|glassy"}
        plain = next(
            (word for key, word in cover.items() if re.search(rf"\b{re.escape(key)}|\({re.escape(key)}", said)), None
        )
        if found := take(
            rf"\b(?:made|built|formed|carved|forged|covered|consisting)\s+(?:entirely\s+|only\s+|all\s+)?(?:out\s+)?(?:of|from|in|with)\s+(?:solid\s+|living\s+|old\s+|pure\s+|dark\s+)?(?:{said})"
            + (
                rf"|\b(?:{plain})(?!\s+(?:\w+\s+)?(?:shields?|clubs?|armor|swords?|staffs?|spears?|sticks?|axes?|hammers?|skulls?))"
                if plain
                else ""
            )
        ):
            look |= own
            color = color or tone
            if "rust" in found.groupdict() and found["rust"]:
                look["rust"], color = 1.0, "#84776c"
            break
    if take(r"\brust(?:y|ed|ing)(?:\s+(?:iron|metal|steel))?"):
        look["rust"] = 1.0
        if form == "biped" and "coat" not in look:
            look.setdefault("metal", "#84776c")
    # How long its fur is, before fur is what it's covered in.
    if "hair" not in look and (
        found := take(r"\b(?:(?P<more>long(?:er)?|thick(?:er)?)|(?:short(?:er)?|thin(?:ner)?))\s+(?:hair|fur|manes?)")
    ):
        look["hair"] = 1.7 if found["more"] else 0.45
    for coat, said in (
        ("scales", r"scal(?:es|y|ed)"),
        ("fur", r"furr?y|fur|hairy|shaggy|wooll?y|fluffy"),
        ("shell", r"chitin(?:ous)?|shiny\s+shell"),
        ("hide", r"leathery|smooth\s+skin"),
    ):
        if found := take(rf"\b(?:{paint}[\s-]+)?(?:{said})(?:\s+(?:skin|hide|coat))?"):
            look.setdefault("coat", coat)
            if found["color"]:
                color = _painted(found)
            if coat == "fur" and re.search(r"shaggy|hairy|fluffy|wool", found[0], re.I):
                look["hair"] = 1.6
    # What it wears and carries.
    for kind, said in _WEAPONS:
        if (
            "weapon" not in look
            and form == "biped"
            and (found := take(rf"\b(?:(?P<big>{_BIG}|bigger|larger|longer)\s+|(?P<small>{_SMALL}|smaller|shorter)\s+)?(?:\w+\s+)?(?:{said})"))
        ):
            look["weapon"] = kind
            if found["big"] or found["small"]:
                look["weapon_size"] = 1.35 if found["big"] else 0.75
            break
    for kind, said in (
        ("bow", r"archers?|bowm[ae]n"),
        ("spear", r"spearm[ae]n|lancers?"),
        ("sword", r"swordsm[ae]n|fighters?|warriors?|soldiers?|guards?"),
        ("staff", r"mages?|wizards?|shamans?|sorcerers?|casters?|priests?|witch(?:es)?"),
        ("axe", r"berserkers?|executioners?|butchers?"),
    ):
        if form == "biped" and take(rf"\b(?:{said})"):
            look.setdefault("weapon", kind)
            if kind in ("bow", "staff"):
                foe["role"] = kind
    if form == "biped":
        if "shield" not in look and take(r"\b(?:\w+\s+)?shields?"):
            look["shield"] = True
        if "armor" not in look and (
            found := take(
                rf"\b(?:in\s+)?(?:(?P<much>heavy|full|thick)\s+|(?P<less>light|little|some)\s+)?(?:{paint}\s+)?(?:(?P<of>iron|steel|golden|bronze|plate)\s+)?(?:armor(?:ed)?|plate\s?mail|pauldrons?)"
            )
        ):
            look["armor"] = 0.4 if found["less"] else 1.0
            if found["color"]:
                look["metal"] = _painted(found)
        if found := take(rf"\b{paint}\s+(?:cloth(?:es|ing)?|loincloths?|rags|robes?|cloaks?|kilts?|skirts?)"):
            look["cloth"] = _painted(found)
    elif "spikes" not in look and take(r"\b(?:heavily\s+)?armor(?:ed)?(?:\s+plates)?"):
        look["spikes"] = "plates"
    # Longer, shorter, larger, smaller.
    for name, said, more, less in _PARTS:
        if name in look and name not in ("hair",):
            take(rf"\b(?:{_BIG}|{_SMALL})\s+(?:{said})")
            continue
        if found := take(
            rf"\b(?P<very>very\s+|really\s+)?(?:(?P<more>{_BIG}|thick|longer|bigger|larger)|(?P<less>{_SMALL}|shorter|smaller|thin))(?:[\s-]+)(?:{said})(?:ed)?|\b(?P<more2>long)[\s-]?(?:{said})(?:ed)?"
        ):
            times = more if found["more"] or found["more2"] else less
            look[name] = round(times ** (1.4 if found["very"] else 1), 2)
    for said, times in (
        (r"muscular|bulky|beefy|stocky|fat|thick|chubby|sturdy|strong-looking|heavyset|burly", 1.35),
        (r"thin|skinny|lean|slim|slender|bony|starving|gaunt|lanky", 0.68),
    ):
        if "bulk" not in look and take(rf"\b(?:{said})"):
            look["bulk"] = times
    # Full of ice, fire or shadow.
    for element, (said, _, tone, fights) in ELEMENTS.items():
        # "Breathes fire" and "casts ice" say what it does. Only a word by itself says what it is.
        if re.search(
            rf"^\s*(?:(?:\w+)\s+){{0,3}}?(?:{said})\s*(?:$|\b(?!\w*\s*(?:balls?|bolts?|shards?|spells?|rays?)))",
            text,
            re.I,
        ) and not re.search(
            rf"\b(?:breath\w*|spit\w*|cast\w*|shoot\w*|throw\w*|hurl\w*|from|to|against|of|with|and)\s+(?:\w+\s+)?(?:{said})\b",
            text,
            re.I,
        ):
            take(rf"\b(?:{said})")
            look = {**full_of(element, form), **look}
            color = color or tone
            foe = {**fights, **foe}
            break
    # Its own color is what's left.
    if color is None and (
        found := take(
            rf"\b{paint}(?:[\s-]+colou?r(?:ed)?)?"
            r"(?![\s-]+(?:fire\w*|flames?|ice|light\w*|balls?|bolts?|magic|(?:\w+\s+)?(?:horns?|antlers?|claws?|teeth"
            r"|tails?|wings?|manes?|hair|spikes?|plates|heads?|legs?|arms?|feet|paws?|ears?)))"
        )
    ):
        color = _painted(found)
    for each in unsaid:
        part = each.partition("-")[2]
        text = re.sub(rf"(?<!-)\b{part}\b", " ", text) + f", {each}"
    return Seen(look, color, foe, re.sub(r"\s+", " ", text).strip())


# Creatures that people ask for and the studio has no body for yet, and the closest that it has.
MISSING: tuple[tuple[str, tuple[str, ...]], ...] = (
    (r"octopus(?:es)?|squids?|krakens?|jellyfish", ("sea_serpent", "slime")),
    (r"sharks?|whales?|orcas?|dolphins?|fish(?:es)?|piranhas?|eels?", ("crocodile", "sea_serpent")),
    (r"horses?|unicorns?|pegasus(?:es)?|zebras?|donkeys?|centaurs?|camels?", ("deer", "bull")),
    (r"elephants?|mammoths?|rhinos?(?:ceros(?:es)?)?|hippos?|triceratops", ("bull", "bear")),
    (r"(?:t[- ]?rex(?:es)?|tyrannosaurus(?:es)?|(?:veloci)?raptors?|dinosaurs?)", ("wyvern", "lizard")),
    (r"frogs?|toads?|turtles?|tortoises?|snails?|slugs?", ("slime", "crab")),
    (
        r"bees?|wasps?|hornets?|mosquito(?:e?s)?|fl(?:y|ies)|dragonfl(?:y|ies)|butterfl(?:y|ies)|moths?|mantis(?:es)?|centipedes?|millipedes?",
        ("ant", "beetle"),
    ),
    (r"cerberus|chimeras?|manticores?|sphinx(?:es)?", ("hellhound", "griffin")),
    (r"medusas?|gorgons?|mermaids?|lamias?", ("cobra", "lizardman")),
    (r"(?:man-?eating\s+|carnivorous\s+)?plants?|venus\s+flytraps?|mushrooms?|scarecrows?", ("treant", "zombie")),
    (r"mimics?|beholders?|floating\s+eyes?|tentacles?", ("slime", "worm")),
    (r"monkeys?|chimpanzees?|kangaroos?|pandas?|giraffes?", ("yeti", "bear")),
    (r"chickens?|ducks?|geese|goose|penguins?|ostrich(?:es)?|roosters?|peacocks?|swans?", ("eagle", "griffin")),
    (r"tanks?|helicopters?|drones?|turrets?|ufos?|spaceships?", ("robot", "beetle")),
    (r"aliens?|mutants?", ("lizardman", "scorpion")),
)
_GONE = [(re.compile(rf"\b(?:{said})\b", re.I), near) for said, near in MISSING]


def without_body(text: str) -> tuple[str, tuple[str, ...]] | None:
    """A creature in a sentence that the studio can't model yet, as it was called, with the closest ones."""
    for said, near in _GONE:
        if found := said.search(text):
            one, _ = single(found[0].casefold())
            return ("fly" if one == "flie" else one), near
    return None


def nobody_like(name: str, near: tuple[str, ...]) -> str:
    """What the chat says about that, with ways to get one all the same."""

    def called(kind: str) -> str:
        label = KINDS[kind].name
        label = label if label.startswith("King ") else label[0].lower() + label[1:]
        return f"{'an' if label[0] in 'aeiou' else 'a'} {label}"

    # A unicorn and a UFO begin with a "you".
    one = f"{'an' if name[0] in 'aeiou' and not name.startswith(('uni', 'ufo')) else 'a'} {name}"
    return (
        f"I have no body for {one} yet, so I didn't add one. The closest that I can model are {called(near[0])} and "
        f"{called(near[1])}: ask for one of them, with the colors and parts you want. You can also bring a model of {one} "
        f'from another program, or make one from a picture, both under Add. Then say "make it an enemy".'
    )
