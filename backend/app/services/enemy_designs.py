"""Several designs of one enemy, for the person to pick from (#483). Nothing is in the world until then.

They differ in body, size and how they move and fight, never only in color. What the sentence said about the enemy
stays as it was in every one of them.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any, NamedTuple

from app.schemas import EnvironmentBlueprint
from app.services.designs import MAX_ROUNDS, NoDesign
from app.services.enemy_words import changed as foe_changed
from app.services.enemy_words import enemy_wanted, foe_in_words, read_about
from app.services.houses import _COLORS as COLORS
from app.services.parts import WRAITH, Parts
from app.services.pieces import PIECES

COUNT = 4
# Body: its size in metres, its color and what glows in it.
BODIES: dict[str, tuple[tuple[float, float, float], str, str]] = {
    "golem": ((3.42, 3.6, 1.59), "#8d9196", "#ff8a3c"),
    "wraith": ((1.5, 2.75, 1.4), "#3b4048", "#8fe6ff"),
}
_COLD = "#63d2ff"


@dataclass
class Recipe:
    """What the designs are made from: what a sentence said about the enemy."""

    foe: dict[str, Any] = field(default_factory=dict)
    body: str | None = None
    # How large next to the usual, or how tall in metres.
    size: float | None = None
    tall: float | None = None
    color: str | None = None
    mood: str | None = None
    left_out: str = ""
    # Designs that were shown already, so that others really are others.
    seen: list[str] = field(default_factory=list)


class Plan(NamedTuple):
    """One kind of enemy. What the sentence said goes over it."""

    name: str
    body: str
    foe: dict[str, Any]
    size: float = 1.0
    color: str | None = None
    glow: str | None = None
    # Which answers to the question it suits.
    moods: tuple[str, ...] = ()


def _casts(
    element: str, count: int | None = None, moves: str | None = None, color: str | None = None
) -> dict[str, Any]:
    more = {"element": element, "count": count, "moves": moves, "color": color}
    return {"how": "cast"} | {name: value for name, value in more.items() if value}


_STRIKE, _CHARGE, _THROW = ({"how": how} for how in ("strike", "charge", "throw"))
# fmt: off
_PLANS = (
    Plan("Stone golem", "golem", {"attacks": [_STRIKE]}, moods=("close", "heavy")),
    Plan("Stone giant", "golem", {"health": 800, "speed": 1.3, "strength": 34, "attacks": [_STRIKE, _THROW]},
         1.7, moods=("close", "heavy")),
    Plan("Little golem", "golem", {"health": 90, "speed": 3.4, "strength": 9, "attacks": [_CHARGE, _STRIKE]},
         0.42, "#a08f78", "#ffd24a", ("close", "quick")),
    Plan("Boulder thrower", "golem", {"health": 260, "speed": 1.9, "strength": 20, "keeps": 12, "attacks": [_THROW]},
         1.1, "#7f8a72", "#b7e04a", ("afar",)),
    Plan("Ember golem", "golem", {"health": 320, "strength": 20, "weak": ["ice"], "tough": ["fire"],
                                  "attacks": [_casts("fire", 2), _STRIKE]},
         1.0, "#3a3433", "#ff4a1c", ("afar", "heavy")),
    Plan("Frost golem", "golem", {"health": 320, "strength": 18, "weak": ["fire"], "tough": ["ice"],
                                  "attacks": [_casts("ice", 8), _STRIKE]},
         1.05, "#9fb6c8", "#5cc8ff", ("afar", "heavy")),
    Plan("Storm golem", "golem", {"health": 280, "strength": 22, "moves": "float", "tough": ["lightning"],
                                  "attacks": [_casts("lightning"), _CHARGE]}, 0.9, "#5d5a72", "#b48cff", ("afar",)),
    Plan("Blind golem", "golem", {"health": 420, "speed": 2.1, "strength": 30, "notice": 0, "hears": 16,
                                  "attacks": [_STRIKE, _CHARGE]}, 1.2, "#6f6a63", "#e8e2d4", ("close", "heavy")),

    Plan("Wraith", "wraith", WRAITH, moods=("afar",)),
    Plan("Frost wraith", "wraith", {**WRAITH, "weak": ["fire"], "attacks": [_casts("ice", 5, "row")]},
         1.0, "#8fa3b5", "#c9f2ff", ("afar",)),
    Plan("Storm wraith", "wraith", {**WRAITH, "moves": "fly", "keeps": 12, "tough": ["lightning"], "strength": 18,
                                    "attacks": [_casts("lightning")]}, 1.0, "#2d2a40", "#c79bff", ("afar",)),
    Plan("Reaper", "wraith", {"moves": "float", "health": 420, "speed": 2.2, "strength": 32,
                              "attacks": [_STRIKE, _CHARGE]}, 1.5, "#26221f", "#ff3b2e", ("close", "heavy")),
    Plan("Hunting shade", "wraith", {"moves": "float", "health": 70, "speed": 4.2, "strength": 10,
                                     "attacks": [_CHARGE]}, 0.65, "#4a3d46", "#ffb35c", ("close", "quick")),
    Plan("Blind mourner", "wraith", {"moves": "float", "health": 240, "speed": 3.0, "strength": 24, "notice": 0,
                                     "hears": 18, "attacks": [_STRIKE]}, 1.15, "#77706a", "#d8ffe0", ("close",)),
    Plan("Fire caller", "wraith", {**WRAITH, "tough": ["fire"], "weak": ["ice"], "strength": 20,
                                   "attacks": [_casts("fire", 4, "around")]}, 1.1, "#4b2622", "#ff7a2a", ("afar",)),
    Plan("Stone caster", "wraith", {"moves": "float", "health": 160, "speed": 2.8, "strength": 15, "keeps": 11,
                                    "attacks": [_THROW]}, 0.9, "#575c4a", "#d6ff7a", ("afar", "quick")),
)
# Something else about the one that somebody liked: what it's called, and what changes.
_LIKE: tuple[tuple[str, dict[str, Any]], ...] = (
    ("Larger", {"size": 1.45, "health": 1.6, "speed": 0.8, "strength": 1.3}),
    ("Smaller", {"size": 0.6, "health": 0.5, "speed": 1.5, "strength": 0.7}),
    ("Quicker", {"speed": 1.7, "health": 0.8}),
    ("Tougher", {"health": 2.2, "speed": 0.85}),
    ("Blind", {"notice": 0, "hears": 16}),
    ("Flying", {"moves": "fly"}),
    ("Stone throwing", {"attacks": [_THROW, _STRIKE]}),
    ("Charging", {"attacks": [_CHARGE, _STRIKE], "keeps": None}),
    ("Fire casting", {"attacks": [_casts("fire", 2), _STRIKE]}),
    ("Ice casting", {"attacks": [_casts("ice", 6), _STRIKE]}),
    ("Circling", {"keeps": 9, "attacks": [_casts("fire", 1, None, _COLD)]}),
)
# fmt: on
_MOODS = {"close": "Close by", "afar": "From afar", "quick": "Small and quick", "heavy": "Large and heavy"}
STYLE = {"text": "Four that fight", "answers": [{"id": name, "label": label} for name, label in _MOODS.items()]}
# The same answers as words in the chat.
WISHES = {
    "close": r"(?:fight(?:s|ing)? )?(?:close(?: by| up)?|up close|melee)(?: ones)?",
    "afar": r"(?:fight(?:s|ing)? )?(?:from )?(?:afar|far away|a distance|range(?:d)?)(?: ones)?",
    "quick": r"(?:more )?(?:small(?:er)?|little|quick(?:er)?|fast(?:er)?)(?: and (?:quick|fast))?(?: ones)?",
    "heavy": r"(?:more )?(?:large|larger|big(?:ger)?|heavy|heavier|huge)(?: and heavy)?(?: ones)?",
}

_SIZES = ((2.2, r"gigantic|enormous|colossal|titanic"), (1.7, r"giant|huge|massive"), (1.35, r"big|large|tall"),
          (0.45, r"tiny|mini(?:ature)?"), (0.6, r"small|little"))
_TALL = re.compile(r"\b(\d+(?:\.\d+)?)\s*(m|met(?:er|re)s?|feet|foot|ft)\s*(?:tall|high|large|big)?\b", re.I)
_BODIES = {"golem": r"(?:stone\s+)?golem|stone\s+(?:monster|giant|enemy)",
           "wraith": r"wraith|specter|spectre|phantom|ghost|reaper"}
_NEW = re.compile(
    r"(?:please\s+)?(?:(?:can|could)\s+you\s+)?"
    r"(?:(?:add|create|make|design|give|build|invent|generate|spawn|put)\s+(?:me\s+)?"
    r"|i\s+(?:want|need|would\s+like|'d\s+like)\s+|i'd\s+like\s+)(?:an?|another|one|some\s+kind\s+of)\s+"
    r"(?P<before>(?:(?!(?:that|which|who|with|for|at|on|against|the|my|to|of|spells?)\b)[\w'-]+\s+){0,6}?)(?P<name>enemy|monster|foe|boss|villain|creature|"
    + "|".join(_BODIES.values()) + r")(?:\s*,?\s*(?P<how>(?:that|which|who|with|and|to)\b.+))?", re.I)


def read(message: str) -> Recipe | None:
    """What a sentence about one new enemy says, or None when it isn't about that."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    found = _NEW.fullmatch(text)
    if not found or len(text) > 300:
        return None
    made, words = Recipe(), " ".join(part for part in (found["before"].strip(), found["how"]) if part)
    made.body = next((body for body, said in _BODIES.items() if re.fullmatch(said, found["name"], re.I)), None)
    words = _look(made, words)
    if found["name"].casefold() == "boss" and not (made.size or made.tall):
        made.size = 1.7
        made.foe = {"health": 900.0}
    change, made.left_out = read_about(words)
    made.foe = {**made.foe, **foe_changed({}, change)}
    return made


def recipe_of(asked: Recipe, commands: list[Any]) -> Recipe | None:
    """What the local AI understood of one enemy that the rules read only in part. None when it did something else."""
    if len(commands) != 1 or getattr(commands[0], "type", None) != "add_object" or commands[0].kind not in BODIES:
        return None
    made = commands[0]
    change, _ = read_about(made.text or "")
    return Recipe(
        foe={**foe_changed({}, change), **asked.foe}, body=asked.body or (made.kind if made.kind != "golem" else None),
        size=asked.size, tall=asked.tall, color=asked.color)


def _look(made: Recipe, words: str) -> str:
    """Takes the size and the color out of some words."""
    if tall := _TALL.search(words):
        metres = float(tall[1]) * (0.3048 if tall[2].casefold().startswith("f") else 1)
        if re.search(r"tall|high|large|big", tall[0], re.I) and 0.3 <= metres <= 40:
            made.tall = round(metres, 2)
            words = f"{words[:tall.start()]} {words[tall.end():]}"
    for size, said in _SIZES:
        words, many = re.subn(rf"\b(?:{said})\b", " ", words, flags=re.I)
        if many:
            made.size = size
    for name, color in COLORS.items():
        if re.search(rf"\b(?:{name})\b(?!\s*(?:balls?|flames?|fire|ice|light))", words, re.I):
            made.color = color
            words = re.sub(rf"\b(?:{name})\b", " ", words, flags=re.I)
            break
    return words


def _foe(recipe: Recipe, plan: Plan, *more: dict[str, Any]) -> dict[str, Any]:
    """The plan's ways with what was said over them, and nothing that speaks against each other."""
    foe = dict(plan.foe)
    for name, value in (each for change in more for each in change.items()):
        if name in recipe.foe or name == "size":
            continue
        if name in ("health", "speed", "strength"):
            usual = {"health": 300, "speed": 1.7, "strength": 18}[name]
            foe[name] = round(foe.get(name, usual) * value, 1)
        elif value is None:
            foe.pop(name, None)
        else:
            foe[name] = value
    foe = {**foe, **recipe.foe}
    foe["speed"] = min(8.0, foe.get("speed", 1.7))
    for name, other in (("weak", "tough"), ("tough", "weak")):
        if name in recipe.foe and other in foe and other not in recipe.foe:
            foe[other] = [kind for kind in foe[other] if kind not in foe[name]] or None
    # Whoever can only strike has to come close.
    if "keeps" in foe and "keeps" not in recipe.foe and all(
            each["how"] in ("strike", "charge") for each in foe.get("attacks") or [_STRIKE]):
        foe.pop("keeps")
    left = {name: value for name, value in foe.items() if value is not None}
    return Parts.model_validate({"foe": left}).saved()["foe"]


def _design(recipe: Recipe, plan: Plan, name: str, *more: dict[str, Any]) -> dict[str, Any]:
    """A plan as an enemy that could stand in the world."""
    foe, (size, body, glow) = _foe(recipe, plan, *more), BODIES[plan.body]
    times = (recipe.size or plan.size) * next((change["size"] for change in more if "size" in change), 1.0)
    if recipe.tall:
        times = recipe.tall / size[1]
    large = [round(each * times, 2) for each in size]
    color, glow = recipe.color or plan.color or body, plan.glow or glow
    recipe_of_model = PIECES["piece_stone_golem" if plan.body == "golem" else "piece_wraith"]["recipe"]
    asset = {**recipe_of_model,
             "materials": {**recipe_of_model["materials"], "body": color, "trim": glow, "glow": glow}}
    thing = {
        "id": "design", "kind": "prop", "prop_kind": plan.body, "label": name[:40], "category": "For games",
        "position": [0, 0, 0], "size": large, "rotation_y": 0, "color": color, "accent": glow,
        "emissive": 0.1, "asset": asset, "parts": {"foe": foe},
    }
    words = foe_in_words(foe)
    differs = f"{large[1]:.1f} m tall. It {words}."
    return {"id": uuid.uuid4().hex[:12], "plan": plan.name, "name": name, "differs": differs, "thing": thing}


def _unlike(made: list[dict[str, Any]], one: dict[str, Any]) -> bool:
    """Whether a design differs from the others in more than its color."""
    def way(design: dict[str, Any]) -> tuple[Any, ...]:
        thing = design["thing"]
        foe = thing["parts"]["foe"]
        return (thing["prop_kind"], round(thing["size"][1], 1), foe.get("moves"), str(foe.get("attacks")),
                foe.get("notice"), foe.get("keeps"))
    return all(way(one) != way(each) for each in made)


def fresh(recipe: Recipe, rng: random.Random) -> list[dict[str, Any]]:
    """Four enemies that are all what the sentence says. The first round begins with the one that everybody expects."""
    plans = [plan for plan in _PLANS
             if recipe.body in (None, plan.body) and (not recipe.mood or recipe.mood in plan.moods)]
    new = [plan for plan in plans if plan.name not in recipe.seen]
    first = [] if recipe.seen else plans[:1]
    order = first + [plan for plan in rng.sample(new, len(new)) if plan not in first]
    # Both bodies get their turn when nobody said which.
    if recipe.body is None:
        by = {body: [plan for plan in order if plan.body == body] for body in BODIES}
        longest = max((len(each) for each in by.values()), default=0)
        turns = [order[0].body, *(body for body in BODIES if body != order[0].body)] if order else []
        order = [by[body][at] for at in range(longest) for body in turns if at < len(by[body])]
    out: list[dict[str, Any]] = []
    for plan in order:
        made = _design(recipe, plan, plan.name)
        if len(out) < COUNT and _unlike(out, made):
            out.append(made)
    # When the words leave little open, the same ones come larger, quicker and so on.
    for name, change in rng.sample(_LIKE, len(_LIKE)):
        if len(out) >= COUNT or not plans:
            break
        if made := _with(recipe, rng.choice(plans), name, change):
            if _unlike(out, made):
                out.append(made)
    if not out:
        raise NoDesign("I have no other enemy like that. Pick one, or describe it in other words.")
    recipe.seen = [*recipe.seen, *(design["plan"] for design in out)][-40:]
    return out


def _with(recipe: Recipe, plan: Plan, name: str, change: dict[str, Any]) -> dict[str, Any] | None:
    """A plan with something else about it, when the sentence left that open."""
    sized = "size" in change
    if (sized and (recipe.size or recipe.tall)) or (not sized and all(part in recipe.foe for part in change)):
        return None
    # What it can do already is nothing else.
    now = _foe(recipe, plan)
    if "moves" in change and now.get("moves") == change["moves"] or "notice" in change and not now.get("notice", 22):
        return None
    return _design(recipe, plan, f"{name} {plan.name[0].lower()}{plan.name[1:]}", change)


def alike(recipe: Recipe, liked: dict[str, Any], rng: random.Random) -> list[dict[str, Any]]:
    """The one somebody liked, with something else about each."""
    plan = next((each for each in _PLANS if each.name == liked.get("plan")), _PLANS[0])
    made = [design for name, change in rng.sample(_LIKE, len(_LIKE)) if (design := _with(recipe, plan, name, change))]
    if not made:
        raise NoDesign("The sentence fixed everything about it, so there is nothing left to change. Pick it, and "
                       "change it under In Play.")
    return made[:COUNT]


def another(
    recipe: Recipe, kept: dict[str, Any], blueprint: EnvironmentBlueprint | None, liked: dict[str, Any] | None,
    answer: str | None = None, rng: random.Random | None = None,
) -> dict[str, Any]:
    """One more round: like one of them, as the answer says, or just others."""
    if len(kept["rounds"]) >= MAX_ROUNDS:
        raise NoDesign("That's a lot of designs. Pick one, or describe another enemy.")
    rng, title = rng or random.Random(uuid.uuid4().hex), "Others"
    if liked:
        title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}"
        return {"title": title, "designs": alike(recipe, liked, rng)}
    if answer:
        if answer not in _MOODS:
            raise NoDesign("That isn't one of the answers.")
        recipe.mood, recipe.seen, title = answer, recipe.seen if recipe.mood == answer else [], _MOODS[answer]
    return {"title": title, "designs": fresh(recipe, rng)}


def changed(recipe: Recipe, kept: dict[str, Any], message: str) -> dict[str, Any] | None:
    """The designs that were just shown, each with what "make them fly" or "make it red" changes. None when it says
    nothing about them. From now on it's part of what was asked for."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    about = re.fullmatch(r"(?:please\s+)?(?:make|let|have|paint|color)\s+(?:it|them|all\s+of\s+them|these)\s+"
                         r"(?P<how>.+)", text, re.I)
    if not about:
        return None
    look = Recipe()
    plain = re.sub(r"\b(?:bigger|larger|taller)\b", "big", re.sub(r"\bsmaller\b", "small", about["how"], flags=re.I),
                   flags=re.I)
    words = _look(look, plain)
    wanted = enemy_wanted(f"make them {words.strip()}") if words.strip(" ,and") else None
    if words.strip(" ,and") and (not wanted or wanted.left or not wanted.change):
        return None
    if not (wanted or look.size or look.tall or look.color):
        return None
    out = []
    for design in kept["rounds"][-1]["designs"]:
        foe = foe_changed(design["thing"]["parts"]["foe"], wanted.change if wanted else {})
        thing = {**design["thing"], "parts": {"foe": foe}}
        times = look.tall / thing["size"][1] if look.tall else look.size or 1.0
        thing["size"] = [round(each * times, 2) for each in thing["size"]]
        if look.color:
            thing["color"] = look.color
            thing["asset"] = {**thing["asset"], "materials": {**thing["asset"]["materials"], "body": look.color}}
        out.append({**design, "id": uuid.uuid4().hex[:12], "thing": thing,
                    "differs": f"{thing['size'][1]:.1f} m tall. It {foe_in_words(thing['parts']['foe'])}."})
    recipe.color, recipe.tall = look.color or recipe.color, look.tall or recipe.tall
    for name in wanted.change if wanted else ():
        recipe.foe[name] = out[0]["thing"]["parts"]["foe"][name]
    return {"title": text[:1].upper() + text[1:40], "designs": out}


def command_of(design: dict[str, Any], standing: dict[str, Any] | None) -> dict[str, Any]:
    """What puts a design into the world, or where the last one stands."""
    thing = design["thing"]
    return {
        "type": "add_object", "kind": thing["prop_kind"], "label": thing["label"], "size": thing["size"],
        "color": thing["color"], "glow": thing["accent"], "parts": thing["parts"],
        "position": standing["position"] if standing else [0, 0, 0],
        "rotation_y": standing["rotation_y"] if standing else 0,
    }


def offer(recipe: Recipe, made: list[dict[str, Any]]) -> str:
    """What the chat says beside them."""
    said = f"Here are {len(made)} enemies to pick from. Nothing is in your world until you pick one."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said
