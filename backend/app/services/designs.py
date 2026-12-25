"""Several designs for one description, for the person to pick from. Nothing is in the world until then.

A set lives in the chat message it was made for, with every round, so designs that weren't picked stay in reach.
It works from the data of a person alone (`engines/people.py`), whatever the studio draws people with.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.engines import people
from app.engines.figure import Figure
from app.services.describe import Looks, now, read_looks, wear

Design = dict[str, Any]

COUNT = 4
MAX_ROUNDS = 12


class NoDesign(ValueError):
    """Words for the person who asked."""


@dataclass
class Recipe:
    """What a design is made from: the edit that puts somebody in the world, and what was said about them."""

    command: dict[str, Any]
    age: people.Age | None
    body: people.Body | None
    role: str | None
    # What they are called in a design's name: "fisherman", "woman".
    noun: str
    words: str
    # What the chat says once one is in the world.
    reply: str = ""
    # What was asked for after the first set, in the words of a description.
    extra: list[str] = field(default_factory=list)
    # From 0, like a real person, to 1, like a drawing. None shows some of each.
    drawn: float | None = None


@dataclass(frozen=True)
class Plan:
    """One way to be built. What the words say about somebody goes over it."""

    name: str
    says: str
    taller: float
    figure: dict[str, float]
    shape: dict[str, float]


# fmt: off
_PLANS = (
    Plan("Lean", "Tall and lean", 1.045, {"weight": -0.5, "muscle": 0.25},
         {"legLength": 0.45, "shoulders": -0.1, "neckLength": 0.35, "faceLength": 0.25,
          "cheeks": -0.3, "faceWidth": -0.3, "jaw": 0.1}),
    Plan("Broad", "Broad and strong", 1.02, {"weight": 0.1, "muscle": 0.7},
         {"shoulders": 0.6, "taper": 0.5, "arms": 0.4, "neckWidth": 0.35, "jaw": 0.55,
          "chinWidth": 0.35, "browRidge": 0.25}),
    Plan("Small", "Small and light", 0.93, {"weight": -0.3, "muscle": 0.12},
         {"shoulders": -0.45, "arms": -0.3, "faceLength": -0.35, "chinHeight": -0.35,
          "eyeSize": 0.3, "noseLength": -0.35, "chinWidth": -0.35}),
    Plan("Sturdy", "Sturdy and round", 0.98, {"weight": 0.38, "muscle": 0.35},
         {"belly": 0.35, "hips": 0.25, "fullness": 0.4, "cheeks": 0.4,
          "faceWidth": 0.35, "noseWidth": 0.3, "legLength": -0.2}),
)
# fmt: on

# Clothes that suit the same life, so a design in other clothes is still who was asked for.
_WARDROBES = (
    {"raincoat", "long-coat", "overalls", "jacket", "jumper", "long-tee"},
    {"black-suit", "suit", "blazer", "bow-tie-suit", "skirt-suit", "shirt"},
    {"robe", "tunic", "tiered-dress", "long-coat"},
    {"halter-dress", "tiered-dress", "ruffle-dress", "lace-dress", "flapper-dress", "skirt-suit"},
    {"plain-shirt", "tee", "loose-tee", "fitted-tee", "shorts", "overalls", "jacket", "skirt", "long-tee"},
)
CLOTHES: dict[str, str] = {
    "raincoat": "raincoat", "long-coat": "long coat", "overalls": "dungarees", "jacket": "jacket",
    "long-tee": "jumper", "jumper": "work shirt", "plain-shirt": "shirt", "tee": "T-shirt", "robe": "robe",
    "tunic": "tunic", "black-suit": "suit", "suit": "double-breasted suit", "bow-tie-suit": "tuxedo",
    "skirt-suit": "skirt suit", "tiered-dress": "long dress", "halter-dress": "evening dress",
    "lace-dress": "short dress", "ruffle-dress": "strapless dress", "skirt": "skirt", "shorts": "shorts",
}  # fmt: skip
_FOR_WOMEN = {
    "skirt-suit", "tiered-dress", "halter-dress", "lace-dress", "ruffle-dress", "flapper-dress", "skirt", "fitted-tee",
}  # fmt: skip
_FOR_MEN = {"suit", "bow-tie-suit", "black-suit", "tee", "shirt"}
HAIR: dict[people.Body, tuple[str, ...]] = {
    "man": ("short hair", "long hair", "a buzz cut", "curly hair", "hair swept back", "a ponytail"),
    "woman": ("long hair", "a bob", "a ponytail", "a braid", "a bun", "short hair", "curly hair", "wavy hair"),
}
_WORN = ("jacket", "trim", "shirt", "trousers", "boots")

STYLE = {
    "text": "Which style should the next ones have?",
    "answers": [
        {"id": "real", "label": "More realistic"},
        {"id": "between", "label": "In between"},
        {"id": "drawn", "label": "More drawn"},
    ],
}
_STYLES = {"real": 0.0, "between": 0.5, "drawn": 1.0}
_CHANGES = {
    "older": ("Older", "older"),
    "younger": ("Younger", "younger"),
    "stronger": ("Stronger", "stronger"),
    "slimmer": ("Slimmer", "slimmer"),
}
CHANGE = {
    "text": "What should change next?",
    "answers": [{"id": name, "label": label} for name, (label, _) in _CHANGES.items()],
}


def _style(drawn: float) -> str:
    """What shows of it with the bodies there are now. Theirs are photos of people, so a drawing only goes so far."""
    return "realistic" if drawn < 0.15 else "smoother skin" if drawn < 0.6 else "smooth skin, larger eyes"


def _short(words: str) -> str:
    return words.removeprefix("a ").removeprefix("an ")


def _with(person: people.Person, **figure: Any) -> people.Person:
    kept = (person.figure or Figure()).model_dump() | figure
    return person.model_copy(update={"figure": Figure.model_validate(kept)})


def _suits(person: people.Person, usual: str | None) -> list[str]:
    """Outfits for somebody, those most like their usual one first."""
    wrong = _FOR_WOMEN if person.body == "man" else _FOR_MEN
    plain = _WARDROBES[4] | {"long-coat", "blazer", "black-suit", "lace-dress"}
    alike = [rack for rack in _WARDROBES if usual in rack] or [plain]
    return [name for name in CLOTHES if name not in wrong and any(name in rack for rack in alike)]


def _build(plan: Plan, child: bool) -> Looks:
    much = 0.4 if child else 1.0
    return Looks(
        figure={name: round(value * much, 2) for name, value in plan.figure.items()},
        shape={name: round(value * much, 2) for name, value in plan.shape.items()},
    )


def _design(recipe: Recipe, name: str, differs: list[str], person: people.Person, height: float) -> Design:
    said = ", ".join([*differs, _style((person.figure or Figure()).drawn or 0)])
    return {
        "id": uuid.uuid4().hex[:12],
        "name": name,
        "differs": said[0].upper() + said[1:],
        "person": person.model_dump(),
        "height": round(height, 2),
    }


def _usual(recipe: Recipe) -> tuple[Looks, Looks, bool]:
    """What the words say, what the work they do wears, and whether the words leave the body open."""
    from app.services.people_chat import _ROLES, _without_nouns

    wish = read_looks(_without_nouns(recipe.words))
    usual = read_looks(_ROLES[recipe.role]) if recipe.role in _ROLES else Looks()
    return wish, usual, not (wish.tall or wish.shape.get("belly") or {"weight", "muscle"} & set(wish.figure))


def _asked(recipe: Recipe, person: people.Person, height: float) -> tuple[people.Person, float]:
    for words in recipe.extra:
        person, height = wear(person, height, read_looks(words, worn=True), str(person.face))
    return person, height


def fresh(recipe: Recipe, clothes: people.Wardrobe, rng: random.Random) -> list[Design]:
    """Different people the same words could mean: other builds, outlines, hair, faces, and ways to be drawn."""
    wish, usual, open_body = _usual(recipe)
    dressed, combed = (
        "outfit" in wish.figure or "top" in wish.change,
        "hairstyle" in wish.change or "cut" in wish.figure,
    )
    plans = rng.sample(_PLANS, len(_PLANS))
    styles = [0.0, 0.35, 0.7, 1.0] if recipe.drawn is None else [recipe.drawn] * COUNT
    age, body = recipe.age, recipe.body
    if years := wish.figure.get("years"):
        age = "child" if years < 14 else "elder" if years > 64 else "adult"
    out: list[Design] = []
    worn: set[str] = set()
    cuts: set[str] = set()
    for slot in range(COUNT):
        look, height = people.new_person(rng, clothes, age, body)
        body = look.body
        face, dyes = str(look.face), {name: getattr(look, name) for name in _WORN}
        look = look.model_copy(update={"hat": "none", "carries": "nothing", "beard": "none"})
        look, height = wear(look, height, usual, face)
        plan = plans[slot % len(plans)]
        look, height = wear(look, height * (plan.taller if open_body else 1), _build(plan, look.age == "child"), face)
        first = (look.figure or Figure()).outfit
        # The first one wears what everybody expects. The others show what else it could be.
        choices = [name for name in _suits(look, first) if name not in worn]
        if not dressed and choices and (slot or not first):
            outfit = rng.choice(choices)
            look, height = wear(look, height, read_looks(CLOTHES[outfit]), face)
            look = look.model_copy(update=dyes)
        hair = rng.choice([cut for cut in HAIR[look.body] if cut not in cuts])
        if not combed and look.age != "child" and look.hairstyle != "bald":
            look, height = wear(look, height, read_looks(hair), face)
            cuts.add(hair)
        look, height = _asked(recipe, *wear(look, height, wish, face))
        look = _with(look, drawn=styles[slot])
        outfit = (look.figure or Figure()).outfit or ""
        worn.add(outfit)
        differs = [plan.says] if open_body else []
        if outfit in CLOTHES:
            differs.append(CLOTHES[outfit])
        if not combed and hair in cuts:
            differs.append(_short(hair))
        kind = (
            plan.name
            if open_body
            else (CLOTHES[outfit].capitalize() if not dressed and outfit in CLOTHES else _short(hair).capitalize())
        )
        out.append(_design(recipe, f"{kind} {recipe.noun}" if open_body else kind, differs, look, height))
    return out


def alike(recipe: Recipe, design: Design, clothes: people.Wardrobe, rng: random.Random) -> list[Design]:
    """The design somebody liked, with one thing different in each: clothes, hair, face, colors."""
    base, height = people.Person.model_validate(design["person"]), float(design["height"])
    if recipe.drawn is not None:
        base = _with(base, drawn=recipe.drawn)
    figure, face = base.figure or Figure(), str(base.face)
    base = _with(
        base,
        shape={
            name: round(now(base, face)[name], 2)
            for name in now(base, face)
            if name not in ("weight", "muscle", "years")
        },
    )
    out: list[Design] = []

    outfit = rng.choice([name for name in _suits(base, figure.outfit) if name != figure.outfit])
    look, tall = wear(base, height, read_looks(CLOTHES[outfit]), face)
    out.append(_design(recipe, "Other clothes", [CLOTHES[outfit]], look, tall))

    hair = rng.choice([cut for cut in HAIR[base.body] if (now_cut := _cut(cut, base.body)) and now_cut != figure.cut])
    look, tall = wear(base, height, read_looks(hair), face)
    out.append(_design(recipe, "Other hair", [_short(hair)], look, tall))

    other, _ = people.new_person(rng, clothes, base.age, base.body)
    body = {
        name: figure.shape[name]
        for name in ("shoulders", "taper", "arms", "belly", "hips", "legLength", "hands")
        if name in figure.shape
    }
    look = _with(
        base.model_copy(update={"face": other.face, "eyes": other.eyes}),
        shape=body,
        cut=figure.cut,
        outfit=figure.outfit,
    )
    out.append(_design(recipe, "Another face", ["same clothes"], look, height))

    dyes = {name: getattr(other, name) for name in _WORN if getattr(other, name) != getattr(base, name)}
    out.append(_design(recipe, "Other colors", ["same person"], base.model_copy(update=dyes), height))
    return out


def _cut(words: str, body: people.Body) -> str | None:
    cut = read_looks(words).figure.get("cut")
    return cut[0 if body == "man" else 1] if isinstance(cut, tuple) else cut


def answered(recipe: Recipe, answer: str) -> str:
    """Takes an answer to the question into the recipe, and says what the next round is called."""
    if answer in _STYLES:
        recipe.drawn = _STYLES[answer]
        return next(each["label"] for each in STYLE["answers"] if each["id"] == answer)
    if answer in _CHANGES:
        label, words = _CHANGES[answer]
        recipe.extra = [*recipe.extra, words][-6:]
        return label
    raise NoDesign("That isn't one of the answers.")


_NUMBERS = {
    word: at
    for at, words in enumerate(("first 1 one", "second 2 two", "third 3 three", "fourth 4 four"))
    for word in words.split()
}
_CHOOSE = r"(?:i(?:'ll| will)? )?(?:pick|choose|take|use|like|want|add|go with) "
_WHICH = rf"(?:the |number |design |no\.? )*(?P<which>{'|'.join(_NUMBERS)}|last|\w+)(?: one| design)?"
_OTHERS = (
    r"(?:(?:show|give|make)(?: me)? )?(?:some |four |4 )?"
    r"(?:others|other ones|more|more designs|more of them|different ones|new ones)"
)
_WISHES = {
    "real": r"(?:more|very) (?:realistic|real|like (?:a )?(?:photos?|real people))"
    r"|less (?:drawn|animated|cartoon\w*|like anime)",
    "drawn": r"(?:more|very) (?:drawn|animated|cartoon\w*|styli[sz]ed|like (?:a )?(?:drawings?|anime|cartoons?))"
    r"|less realistic",
    "between": r"(?:something )?in between",
    **{name: rf"{words}(?: ones)?" for name, (_, words) in _CHANGES.items()},
}


@dataclass(frozen=True)
class Wish:
    """What a message says about the designs that were just shown."""

    pick: str | None = None
    like: str | None = None
    answer: str | None = None


def read(message: str, kept: dict[str, Any]) -> Wish | None:
    """"The second one", "others", "more like the lean one", "make them more realistic". None when it's about something else."""
    words = re.sub(r"\s+", " ", re.sub(r"[^\w\s'.-]", " ", message.casefold())).strip(" .")
    words = re.sub(r"^(?:please|ok|okay|yes|no) |(?: please)$", "", words)
    shown = kept["rounds"][-1]["designs"]

    def named(word: str) -> str | None:
        if word == "last":
            return shown[-1]["id"]
        if word in _NUMBERS:
            return shown[_NUMBERS[word]]["id"] if _NUMBERS[word] < len(shown) else None
        found = [design["id"] for design in shown if word in design["name"].casefold().split()]
        return found[0] if len(found) == 1 else None

    if match := re.fullmatch(rf"(?:show me |make )?more like {_WHICH}", words):
        found = named(match["which"])
        return Wish(like=found) if found else None
    if match := re.fullmatch(rf"(?:{_CHOOSE})?{_WHICH}", words):
        found = named(match["which"])
        if found:
            return Wish(pick=found)
    if re.fullmatch(_OTHERS, words):
        return Wish()
    asked = re.sub(r"^(?:(?:make|show|draw)(?: them| me| all of them)?|i want(?: them)?|they should be) ", "", words)
    return next((Wish(answer=name) for name, said in _WISHES.items() if re.fullmatch(said, asked)), None)
