"""Sentences that change a creature in the world (#442): "give the wolf horns", "make the knights red and faster".

Read exactly, with or without the local AI. A sentence with a word that isn't understood goes to the AI whole.
"""

from __future__ import annotations

import json
import re
from typing import Any

from app.engines.creatures import KINDS, fights_as, kind_of, sized
from app.services.creature_words import COLORS, looks, single
from app.services.enemy_words import changed, read_about
from app.services.scene_edits import MAX_SELECTED_OBJECTS, SceneEditBatch

_THE = r"(?:(?:the|my|this|that|these|those|every|each)\s+|all\s+(?:of\s+)?(?:the\s+)?|both\s+(?:the\s+)?)?"
_START = r"^(?:please\s+|now\s+|can\s+you\s+|could\s+you\s+)*"
_PAINT = rf"(?:(?:dark|deep|light|pale|bright|glowing)\s+)?(?:{'|'.join(COLORS)})"
# What they say, and the same said as what the creature is like.
_ASKS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(_START + pattern + r"$", re.I), how)
    for pattern, how in (
        (r"(?:turn|change|transform|make|morph)\s+(?P<who>.+?)\s+in(?:to)?\s+(?P<how>.+)", "into {how}"),
        (
            r"(?:remove|delete|take\s+(?:off|away))\s+(?P<who>.+?)(?:['’]s|(?<=s)['’])\s+(?P<how>[\w\s-]+)",
            "without {how}",
        ),
        (
            r"(?:remove|delete|take|cut)\s+(?:off\s+|away\s+)?(?:the\s+|its\s+|his\s+|her\s+|their\s+)?(?P<how>[\w\s-]+?)\s+"
            r"(?:away\s+)?(?:from|off|of)\s+(?P<who>.+)",
            "without {how}",
        ),
        (r"(?:add|put|attach|stick)\s+(?P<how>.+?)\s+(?:on(?:to)?|to)\s+(?P<who>.+)", "{how}"),
        (
            rf"(?:make|paint|colou?r|turn|set|change)\s+(?P<who>.+?)(?:['’]s|(?<=s)['’])\s+(?P<part>[\w\s-]+?)\s+(?:to\s+)?(?P<how>{_PAINT}|\w+er|huge|tiny|short|long|big|small)",
            "{how} {part}",
        ),
        (r"(?:make|let|have)\s+(?P<who>.+?)(?:['’]s|(?<=s)['’])\s+(?P<how>.+)", "{how}"),
        (r"(?:make|paint|colou?r|dye|turn|let|have|give|equip|arm|cover|dress)\s+(?P<who>.+)", "{how}"),
        (
            r"(?P<who>.+?)\s+(?:should|must|needs?\s+to|has\s+to|have\s+to)\s+(?:be|have|get|wear|carry|hold)\s+(?P<how>.+)",
            "{how}",
        ),
    )
)
_ITS = re.compile(
    rf"({_START}(?:make|paint|colou?r|turn|set|change|remove|delete|take\s+(?:off|away)|let|have)\s+)"
    r"(its|his|her|their)\s+",
    re.I,
)
_SIZES: tuple[tuple[str, float], ...] = (
    (r"(?:twice|two\s+times|2x|double)\s+(?:as\s+(?:big|large|tall)|the\s+size|its\s+size|bigger|larger)", 2.0),
    (r"(?:three\s+times|3x|triple)\s+(?:as\s+(?:big|large|tall)|the\s+size|its\s+size|bigger|larger)", 3.0),
    (r"half\s+(?:as\s+(?:big|large|tall)|the\s+size|its\s+size)", 0.5),
    (r"(?:much|a\s+lot|way|far)\s+(?:bigger|larger|taller)|gigantic|giant|enormous|huge", 1.8),
    (r"(?:much|a\s+lot|way|far)\s+(?:smaller|shorter)|tiny", 0.5),
    (r"(?:a\s+(?:bit|little)\s+|slightly\s+)(?:bigger|larger|taller)", 1.15),
    (r"(?:a\s+(?:bit|little)\s+|slightly\s+)(?:smaller|shorter)", 0.87),
    (r"bigger|larger|taller|big|large", 1.35),
    (r"smaller|shorter|small|little", 0.74),
)
_TALL = re.compile(r"(\d+(?:\.\d+)?)\s*-?\s*(m|met(?:er|re)s?|f(?:ee|oo)t|ft)\b(?:\s+(?:tall|high|big|large))?", re.I)
# A word about a part of it, which says nothing about how large all of it is.
_OF_IT = (
    r"horns?|antlers?|wings?|tails?|heads?|legs?|arms?|necks?|manes?|hair|fur|ears?|swords?|axes?|hammers?|clubs?"
    r"|spears?|bows?|staffs?|scythes?|daggers?|shields?|armor"
)


def is_creature(obj: dict[str, Any]) -> bool:
    return (obj.get("asset") or {}).get("archetype") == "creature"


def _whom(words: str, creatures: list[dict[str, Any]], selected: str | None) -> list[dict[str, Any]]:
    """The creatures that some words are about."""
    said = re.sub(rf"^{_THE}", "", words.strip().casefold()).strip()
    chosen = next((obj for obj in creatures if obj["id"] == selected), None)
    if said in ("it", "him", "her", "this", "that", "this one", "that one", "one"):
        return [chosen] if chosen else []
    if said in ("them", "these", "those", "all of them", "they"):
        return [obj for obj in creatures if chosen and _called(obj) == _called(chosen)]
    if most := re.match(r"(biggest|largest|tallest|smallest|shortest)\s+(.+)", said):
        among = _whom(f"all {most[2]}", creatures, None) or _whom(most[2], creatures, None)
        by_height = sorted(among, key=lambda obj: obj["size"][1], reverse=most[1] in ("biggest", "largest", "tallest"))
        return by_height[:1]
    everybody = bool(re.match(r"(?:all|every|each|both|these|those)\b", words.strip(), re.I))
    if re.fullmatch(r"creatures?|enem(?:y|ies)|monsters?|foes?|animals?|beasts?", said):
        fits = creatures
        many = everybody or said.endswith("s")
    else:
        fits = [
            obj
            for obj in creatures
            if said
            in (name := _called(obj), f"{name}s", f"{name}es", re.sub(r"f$", "ves", name), re.sub(r"man$", "men", name))
        ]
        if not fits:
            kinds = [name for name, kind in KINDS.items() if re.fullmatch(rf"(?:{kind.said})", said, re.I)]
            fits = [obj for obj in creatures if obj["asset"]["params"].get("kind") in kinds]
        many = everybody or not any(said == _called(obj) for obj in fits) and said.endswith(("s", "men", "mice"))
    if many or len(fits) < 2:
        return fits
    # One of several: the selected one, and all of them when none is, since they came as one.
    return [chosen] if chosen in fits else fits


def _called(obj: dict[str, Any]) -> str:
    return re.sub(r"\s*\d+$", "", str(obj.get("label", ""))).casefold()


def _asked(text: str, creatures: list[dict[str, Any]], selected: str | None) -> tuple[list[dict[str, Any]], str] | None:
    """Who a sentence is about, and how they should be."""
    # "Its axe" is the axe of it, like "the ogre's axe".
    text = _ITS.sub(lambda found: f"{found[1]}{'them' if found[2].casefold() == 'their' else 'it'}'s ", text, count=1)
    for pattern, like in _ASKS:
        found = pattern.match(text)
        if not found:
            continue
        said = found.groupdict()
        if "how" in said:
            if whom := _whom(said["who"], creatures, selected):
                return whom, like.format(**{"part": "", **said})
            continue
        # "Make the black wolf white": the longest start of it that names somebody is who it's about.
        words = said["who"].split()
        for at in range(min(len(words) - 1, 6), 0, -1):
            if whom := _whom(" ".join(words[:at]), creatures, selected):
                return whom, re.sub(r"^(?:out\s+)?of\s+", "made of ", " ".join(words[at:]))
    return None


def creature_changes(message: str, objects: list[dict[str, Any]], selected: str | None) -> SceneEditBatch | None:
    """What a sentence changes about creatures in the world. None when it's about something else or has more in it."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    creatures = [obj for obj in objects if is_creature(obj)]
    if not creatures or len(text) > 300 or not (asked := _asked(text, creatures, selected)):
        return None
    whom, how = asked
    if len(whom) > MAX_SELECTED_OBJECTS:
        return None
    kind, tall, times = None, None, 1.0
    if becomes := re.match(r"\s*(?:into\s+(?:an?\s+)?|an?\s+)(?P<words>.+)", how, re.I):
        for name, each in KINDS.items():
            if found := re.search(rf"\b(?:{each.said})\b", becomes["words"], re.I):
                # "A horned helmet" and "a dragon's tail" aren't another kind.
                if re.match(r"['’]s", becomes["words"][found.end() :]):
                    continue
                if kind is None or len(found[0]) > len(kind[1]):
                    kind = name, found[0]
        if kind:
            how = re.sub(rf"\b{re.escape(kind[1])}\b", " ", becomes["words"], count=1)
    if found := _TALL.search(how):
        tall = float(found[1]) * (0.3048 if found[2].casefold().startswith("f") else 1)
        how = f"{how[: found.start()]} {how[found.end() :]}"
    for said, size in _SIZES:
        how, many = re.subn(rf"\b(?:{said})\b(?!\s+(?:\w+\s+)?(?:{_OF_IT})\b)", " ", how, flags=re.I)
        if many:
            times = size
            break
    form = KINDS[kind[0] if kind else kind_of(whom[0]["asset"]["params"].get("kind"))].form
    seen = looks(how, form)
    seen.foe.pop("role", None)
    attack = seen.foe.pop("attack", None)
    left = re.sub(
        r"\b(?:an?|the|some|its?|his|her|their|with|and|in|of|on|has|have|be|is|are|colou?r(?:ed)?|made|look|looking|like|glow(?:ing|s)?|pair|set|also|too|more|both|one|two)\b|[^\w\s]",
        " ",
        seen.left,
        flags=re.I,
    ).strip()
    change, unknown = read_about(seen.left) if left else ({}, "")
    if unknown or left and not change:
        return None
    about = bool(kind or tall or times != 1 or seen.look or seen.color or seen.foe)
    # Only about how it fights, or about nothing. One that doesn't fight isn't made to here.
    if not about and not (change and all("foe" in (obj.get("parts") or {}) for obj in whom)):
        return None
    change = {**seen.foe, **change}
    commands: list[dict[str, Any]] = []
    fights: dict[str, list[str]] = {}
    for obj in whom:
        own = {"type": "update_object", "object_id": obj["id"]}
        look = seen.look | ({"kind": kind[0]} if kind else {})
        if look:
            own["creature"] = look
        if seen.color:
            own["color"] = seen.color
        was = kind_of(obj["asset"]["params"].get("kind"))
        high = tall or obj["size"][1] * times * (
            KINDS[kind[0]].size[1] / KINDS[was].size[1] if kind and times == 1 else 1
        )
        if tall or times != 1 or kind:
            own["size"] = sized(kind[0] if kind else was, min(40.0, max(0.2, high)))
        if kind:
            name, _ = single(kind[1])
            own["label"] = name[:1].upper() + name[1:]
        if len(own) > 2:
            commands.append(own)
        foe = (obj.get("parts") or {}).get("foe")
        if foe and (change or attack):
            if kind:
                foe = fights_as(foe, was, kind[0])
            new = changed(
                foe,
                {**change, **({"attacks": [attack]} if attack and "attacks" not in change else {})},
                also=bool(attack),
            )
            fights.setdefault(json.dumps({**obj["parts"], "foe": new}, sort_keys=True), []).append(obj["id"])
    commands += [{"type": "set_parts", "object_ids": ids, "parts": json.loads(parts)} for parts, ids in fights.items()]
    return SceneEditBatch.model_validate({"commands": commands})
