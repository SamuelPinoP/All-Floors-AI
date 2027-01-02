"""Who a spell calls to the player's side, and where it takes the player, read from a sentence (#438).

"Summons two ice wolves with horns for 30 seconds" names a creature the way "add an ice wolf with horns" does, so the
same words are read by the same code.
"""

from __future__ import annotations

import re
from typing import Any, NamedTuple

from app.engines.creatures import KINDS, CreatureLook
from app.services.creature_edits import creature_changes
from app.services.creature_words import named, without_body
from app.services.enemy_designs import Recipe, described
from app.services.pieces import creature_recipe
from app.services.spell_helpers import MOST_HELPERS, OTHERS, Helper, fighting, kind_of, resized, usual, whole
from app.services.spells import Effect

_COUNTS = {
    "a": 1,
    "an": 1,
    "one": 1,
    "my": 1,
    "the": 1,
    "your": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "some": 3,
    "several": 4,
    "many": 4,
    "a couple of": 2,
    "a pair of": 2,
    "a few": 3,
    "a pack of": 4,
    "an army of": 4,
    "a group of": 4,
    "a swarm of": 4,
    "a horde of": 4,
    "another": 1,
}
_COUNT = rf"(?P<count>{'|'.join(sorted(_COUNTS, key=len, reverse=True))}|\d{{1,3}})"
# Words for somebody at your side that don't say what they are, and the body they get. None is anybody.
_ANYBODY: tuple[tuple[str, str | None], ...] = (
    (r"(?:iron |steel )?(?:body)?guards?|guardians?|protectors?|soldiers?|warriors?|champions?|heroe?s?", "knight"),
    (r"undead|dead|army|armies|minions?|servants?", "skeleton"),
    (r"(?:stone |rock |ice |fire |lava )?(?:elementals?|golems?|colossus|giants? of stone)", "golem"),
    (r"(?:ghosts?|spirits?|wraiths?|phantoms?|specters?|spectres?)(?!\s+ships?)", "wraith"),
    (r"demons?|devils?|imps?", "gargoyle"),
    (
        r"helpers?|all(?:y|ies)|friends?|companions?|creatures?|animals?|pets?|beasts?|monsters?|familiars?|somebody|someone"
        r"|fighters?|partners?",
        None,
    ),
)
_VERB = (
    r"(?:summon|conjure?|spawn|unleash|call|raise?|bring|release|send|rais)(?:s|es|ing)?(?:\s+(?:up|forth|in|out|me|us"
    r"|back))?\s+(?:for\s+me\s+)?"
)
# Where the words about somebody end, and the rest of the sentence goes on.
_ENDS = re.compile(
    r"\s*(?:[,;!?\0]|\.(?!\d)|$|\b(?:when|whenever|if|every|once|where\s+i|on\s+(?:the\s+)?(?:key\s+)?[A-Za-z0-9]\b(?!\w)|with\s+(?:the\s+)?"
    r"(?:key|letter|button)\b|with\s+[A-Za-z0-9](?=\s*(?:$|[,.;]))|(?:for|during)\s+\d|(?:for|during)\s+(?:a|half)\s+"
    r"|called|named|and\s+(?:then\s+)?(?:heal|shield|push|pull|throw|hit|burn|freez|slow|teleport|jump|blink|strike|stun|put"
    r"|send|summon|call|cast|deal|do|also|it|the|lands?|drops?|rains?|shoots?|fires?)\w*|then\b|using\b|plus\b|as\s+well\b"
    r"|cooldown|cool\s+down))",
    re.I,
)
# What everybody who is called does, so it says nothing.
_SERVES = re.compile(
    r"\s*\b(?:(?:that|who|which|to|and|will|it|they|he|she)\s+)*(?:fights?|helps?|protects?|defends?|guards?|attacks?|follows?"
    r"|stays?|serves?|kills?|hunts?|assists?|aids?|supports?|comes?|appears?|obeys?|joins?)\b(?:\s+(?:for|with|beside|by|at|to"
    r"|alongside|next|me|my|you|us|the|side|all|enem(?:y|ies)|foes?|monsters?|targets?|them|it|in|battle|and|against|everyone"
    r"|near|nearby|comes?|fights?|attacks?|protects?|help\w*|a|while|up|out|of|ground))*"
    r"|\s*\b(?:to|at|by|on|beside|next\s+to|near|with)\s+(?:my|me|your|our)\s*(?:side|aid|help|own)?\b"
    r"|\s*\bas\s+(?:my|an?)\s+(?:all(?:y|ies)|helpers?|friends?|companions?|pets?)\b"
    r"|\s*\b(?:for\s+a\s+(?:while|moment|bit|time)|out\s+of\s+the\s+ground|from\s+the\s+(?:ground|dead|earth|grave))\b",
    re.I,
)
_LASTS = re.compile(
    r"\s*(?:,|and)?\s*(?:\b(?:that|who|which|it|they)\s+)?(?:\b(?:lasts?|stays?|fights?|remains?|lives?|helps?)\b[\w\s]{0,24}?)?"
    r"\b(?:for|during|lasting|lasts?|stays?)\s+(?:about\s+)?(?:(?P<n>\d{1,3}(?:\.\d+)?)|(?P<word>a|half\s+a|one|two))\s*"
    r"(?P<unit>seconds?|secs?|s|minutes?|mins?)\b",
    re.I,
)


class Called(NamedTuple):
    """Somebody that a sentence calls."""

    effect: Effect
    # Whether it only said "a helper", so that it may be anybody.
    open: bool


def _seconds(found: re.Match[str]) -> float:
    words = (found["word"] or "").casefold()
    count = float(found["n"]) if found["n"] else 0.5 if words.startswith("half") else 2.0 if words == "two" else 1.0
    return min(120.0, count * (60 if found["unit"].casefold().startswith("m") else 1))


def _who(words: str) -> tuple[str, str | None, int, int, bool] | None:
    """The body that some words name, what they called it, where the name stands, and whether it means anybody."""
    # One that is tame elsewhere is called to fight here.
    if one := named(words) or named(f"{words} | fights"):
        if one.end <= len(words) and not re.match(
            r"\s+(?:ships?|balls?|bolts?|shards?|storms?)\b", words[one.end :], re.I
        ):
            return one.kind, one.name, one.start, one.end, False
    for said, kind in _ANYBODY:
        if found := re.search(rf"\b(?:{said})(?![\w'])", words, re.I):
            exact = kind in OTHERS
            return kind or "wolf", found[0] if exact else None, found.start(), found.end(), not exact
    return None


def helper_from(words: str) -> tuple[Helper, float, bool] | None:
    """Whom some words describe: "three ice wolves with horns". With their health, or 0 for the usual, and whether the
    words leave open who it is."""
    words = re.sub(r"\s+", " ", words).strip()
    count = 1
    if found := re.match(rf"(?:{_COUNT})\s+", words, re.I):
        said = found["count"].casefold()
        count, words = int(said) if said.isdigit() else _COUNTS[said], words[found.end() :]
    who = _who(words)
    # A name comes soon, or it's about something else.
    if who is None or len(words[: who[2]].split()) > 6:
        return None
    kind, name, start, end, open_ = who
    if re.match(r"(?:\w+\s+)?(?:balls?|bolts?|shards?|spikes?|arrows?)\b", words[end:].strip(), re.I):
        return None
    if (not found or found["count"].casefold() in ("the", "my", "your")) and re.search(
        r"(?:s|men|mice|undead|dead)$", words[start:end], re.I
    ):
        count = 3
    made = Recipe(creature=kind if kind in KINDS else None, count=count)
    about = re.sub(r"\b(?:stone|rock)\b", " ", words[start:end], flags=re.I) if kind == "golem" else ""
    described(
        made,
        f"{words[:start]} {about if 'golem' not in about.casefold() else ''} | {_SERVES.sub(' ', words[end:])}",
        KINDS[kind].form if kind in KINDS else "biped",
    )
    return _made(made, kind, name, min(MOST_HELPERS, max(1, count))), float(made.foe.get("health", 0)), open_


def _made(made: Recipe, kind: str, name: str | None, count: int) -> Helper:
    base = usual(kind)
    height = made.tall or base["size"][1] * (made.size or 1)
    label = (name[:1].upper() + name[1:].casefold()) if name else base["label"]
    if kind in OTHERS:
        label = base["label"] if re.fullmatch(r"golems?|(?:stone|rock)\s+\w+", label, re.I) else label.removesuffix("s")
    given = {name_: made.foe[name_] for name_ in ("strength", "speed", "moves") if made.foe.get(name_)}
    if made.size and made.size > 1 and "strength" not in given:
        given["strength"] = round(base["strength"] * min(2.0, made.size), 1)
    if made.foe.get("attacks"):
        given["fights"] = fighting(made.foe["attacks"])
    look = CreatureLook.model_validate({"kind": kind, **(made.look if kind in KINDS else {})})
    if kind in OTHERS and made.look.get("iris"):
        look = CreatureLook(kind=kind, iris=made.look["iris"])
    helper = Helper(label=label[:40], look=look, color=made.color, count=count, **given)
    done, _ = whole(helper)
    return helper.model_copy(update={"size": tuple(resized(done, height))})


def read_call(text: str) -> tuple[Called | None, str]:
    """Whom a sentence calls to the player's side, and the sentence without it."""
    for found in re.finditer(rf"\b{_VERB}", text, re.I):
        rest = text[found.end() :]
        lasts, until = 0.0, _ENDS.search(rest)
        words = rest[: until.start()] if until else rest
        if (one := helper_from(words)) is None:
            continue
        helper, health, open_ = one
        after = rest[len(words) :]
        if time := _LASTS.match(after) or _LASTS.search(words):
            lasts = _seconds(time)
            after = after[time.end() :] if time.re.match(after) else after
        # "For 20 seconds to fight for me" goes on about them.
        after = _SERVES.sub("", after, count=1) if _SERVES.match(after) else after
        return Called(Effect(what="summon", much=health, lasts=lasts, helper=helper), open_), re.sub(
            r"\s+", " ", f"{text[: found.start()]} {after}"
        ).strip()
    return None, text


def nobody(text: str) -> str | None:
    """What to answer when a spell should call somebody that there is no body for."""
    if not (found := re.search(rf"\b{_VERB}", text, re.I)) or not (none := without_body(text[found.end() :])):
        return None
    name, near = none
    first, second = (KINDS[kind].name.casefold() for kind in near[:2])
    return (
        f"I have no body for {'an' if name[0] in 'aeio' else 'a'} {name} yet, so I changed nothing. The closest that a "
        f'spell can call are a {first} and a {second}: say "a spell that calls a {first} to my side", with the '
        "colors and parts you want."
    )


_ME = r"(?:\s+(?:me|you|us|myself|the\s+player))"
_NOT_THEM = r"(?!\s+(?:(?:the|all|an?|any|every|each|my)\s+)*(?:enem|them\b|him\b|her\b|foe|target|monster|golem))"
_THERE = (
    r"(?:\s+(?:instantly|quickly|right|straight|directly|forwards?|ahead|away|there|over|up|on(?!\s+(?:key\s+)?[A-Za-z0-9]\b)|in|into|onto|from|here|to"
    r"|towards?|at|near|beside|next\s+to|behind|wherever|where|the|a|an|my|any|spot|place|point|position|location|ground"
    r"|i(?:'m| am)?|look(?:s|ing)?(?:\s+at)?|aim(?:s|ing)?(?:\s+at)?|point(?:s|ing)?(?:\s+at)?|target(?:ed)?"
    r"|enem(?:y|ies)"
    r"|it(?:\s+(?:lands?|hits?|strikes?))?|that(?!\s+(?:also|heals?|does|throws?))|of|short|distance|about|up\s+to|as\s+far\s+as|max(?:imum)?"
    r"|(?P<much>\d{1,3}(?:\.\d+)?)\s*-?\s*(?P<unit>m|met(?:er|re)s?|ft|feet|foot|yards?))(?![\w']))*"
)
_JUMP = re.compile(
    rf"\b(?:(?:teleport|blink|warp)(?:s|ing|ation)?{_NOT_THEM}{_ME}?|(?:makes?|lets?|helps?|have|allows?){_ME}\s+(?:to\s+)?(?:instantly\s+)?"
    rf"(?:teleport|blink|warp|jump|leap|dash|hop|(?:move|go|fly|appear)(?=\s+(?:to|straight|where|there|\d)))|(?:jump|leap|dash|hop|zip)(?:s|ing)?{_ME}"
    rf"|(?:moves?|takes?|brings?|carr(?:y|ies)|throws?|launch(?:es)?|sends?|puts?|transports?|jumps?|flings?){_ME}"
    r"(?=\s+(?:instantly|straight|right|directly|forward|ahead|to|towards?|there|where|over|behind|up\s+to|near|next|\d))"
    r"|(?:jump|leap|dash|hop)(?:s|ing)?(?=\s+(?:spell|forward|ahead|to\s+(?:where|the\s+(?:spot|place|point))|\d|up\s+to))"
    rf"){_THERE}",
    re.I,
)


def read_jump(text: str) -> tuple[Effect | None, str]:
    """Whether a sentence takes the player somewhere, and the sentence without it."""
    if not (found := _JUMP.search(text)):
        return None, text
    much = 0.0
    if found["much"]:
        much = float(found["much"]) * {"f": 0.3048, "y": 0.9144}.get(found["unit"][0].casefold(), 1)
    where = re.search(
        r"\b(?:where(?:ver)?\s+i\s+\w+(?:\s+at)?|spot|place|point|enem(?:y|ies)|target\w*)\b", found[0], re.I
    )
    # Where it goes is also where the spell goes, so those words stay.
    kept = "" if not where else " at the enemy" if re.match(r"enem|target", where[0], re.I) else " where I look"
    return Effect(what="jump", much=min(100.0, round(much, 1))), re.sub(
        r"\s+", " ", f"{text[: found.start()]}{kept} {text[found.end() :]}"
    ).strip()


_HELPER = (
    r"(?:the|my|its|this|that|their)\s+(?:(?:summoned|called)\s+)?"
    r"(?:helpers?|creatures?|companions?|all(?:y|ies)|minions?|pets?)"
)
_STAYS = re.compile(
    r"\b(?:stays?|lasts?|fights?|remains?|lives?|helps?)\b(?:\s+\w+){0,3}?\s+(?:for\s+)?"
    r"(?P<n>\d{1,3}(?:\.\d+)?)()\s*(?P<unit>seconds?|secs?|s|minutes?|mins?)\b",
    re.I,
)
_MANY = re.compile(
    rf"\b(?:(?:call|summon|bring|make|have|send)\w*\s+(?:it\s+|them\s+|there\s+be\s+)?)?{_COUNT}\s+"
    r"(?:of\s+(?:them|it|those)|instead|at\s+once)\b",
    re.I,
)


_ATTACKS: dict[str, dict[str, Any]] = {"close": {"how": "strike"}, "arrows": {"how": "throw", "thrown": "arrow"}}


def change_call(text: str, effect: dict[str, Any]) -> dict[str, Any] | None:
    """What a sentence changes about somebody that a spell calls: "make the wolf bigger", "give the helper horns". None
    when it's about something else."""
    helper = effect["helper"]
    text = re.sub(r"\s+", " ", text).strip(" .!")
    text = re.sub(rf"\b{_HELPER}\b", f"the {helper['label']}", text, flags=re.I)
    text = re.sub(r"\s+(?:of|from|in|for)\s+(?:the|my|that|this)\s+(?:[\w'-]+\s+){0,3}?spell\b", "", text, flags=re.I)
    name = re.escape(helper["label"].casefold())
    said = name if helper["look"]["kind"] not in KINDS else rf"{name}|{KINDS[helper['look']['kind']].said}"
    if not re.search(rf"\b(?:{said})(?:s|es)?\b", text, re.I) and not _MANY.match(text):
        return None
    if found := _STAYS.search(text):
        seconds = float(found["n"]) * (60 if found["unit"].casefold().startswith("m") else 1)
        return {**effect, "lasts": min(120.0, max(1.0, seconds))}
    if found := _MANY.search(text):
        said_ = found["count"].casefold()
        count = int(said_) if said_.isdigit() else _COUNTS[said_]
        return {**effect, "helper": {**helper, "count": min(MOST_HELPERS, max(1, count))}}
    if helper["look"]["kind"] not in KINDS:
        return None
    look = {name_: value for name_, value in helper["look"].items()}
    obj = {
        "id": "helper",
        "label": helper["label"],
        "size": helper["size"],
        "color": helper["color"],
        "asset": creature_recipe(look, helper["color"]),
        "parts": {
            "foe": {
                "health": effect["much"],
                "strength": helper["strength"],
                "speed": helper["speed"],
                "attacks": [_ATTACKS.get(helper["fights"], {"how": "cast", "element": helper["fights"]})],
            }
        },
    }
    batch = creature_changes(text, [obj], "helper")
    if batch is None:
        return None
    new = {**helper, "look": look}
    much = effect["much"]
    for command in batch.commands:
        if command.type == "set_parts" and command.parts and command.parts.foe:
            foe = command.parts.foe
            much = foe.health
            new |= {"strength": foe.strength, "speed": foe.speed, **({"moves": foe.moves} if foe.moves else {})}
            ways = [fighting([each.model_dump(exclude_none=True)]) for each in foe.attacks or []]
            # Being made of ice is no reason to fight in another way.
            if ways and helper["fights"] not in ways:
                new["fights"] = ways[0]
            continue
        change = command.creature.model_dump(exclude_none=True) if command.creature else {}
        if "kind" in change and change["kind"] != look["kind"]:
            # Another kind brings its own colors, voice and ways.
            base = usual(change["kind"])
            new |= {name_: base[name_] for name_ in ("speed", "moves", "voice", "strength", "fights")}
            new |= {"color": None}
            new["look"] = {"kind": change["kind"]}
            much = 0.0
        new["look"] = {**new["look"], **change}
        new |= {"color": command.color} if command.color else {}
        if command.color:
            new["look"] = {
                name_: value
                for name_, value in new["look"].items()
                if name_ not in ("belly", "marks") or name_ in change
            }
        new |= {"size": list(command.size)} if command.size else {}
        new |= {"label": command.label} if command.label else {}
    return {**effect, "much": much, "helper": {name_: value for name_, value in new.items() if value is not None}}


def same_kind(effect: dict[str, Any], words: str) -> bool:
    """Whether some words name who this calls."""
    return kind_of(effect["helper"]["look"]) == (who[0] if (who := _who(words)) else None)
