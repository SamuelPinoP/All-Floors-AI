"""The thing in a sentence that a spell should throw, drop or raise (#434).

"A giant anvil falls on the enemy", "my dragon flies at the golem": the words name something in the world, something
of somebody's own, or something the studio has. Each of them is taken out of the sentence and a stand-in put in its
place, so `spell_chat.py` reads the rest of it like any other sentence about a spell.
"""

from __future__ import annotations

import difflib
import re
from typing import Any, NamedTuple

from app.services.creature_words import named, without_body
from app.services.pieces import PIECES
from app.services.spell_things import SEEN, Goes, Shown, Thing, alive, object_of, painted, scaled, thing_of
from app.services.starters import starters

# What people call the things that the studio has. The longest name in a sentence counts.
_IN_STORE: dict[str, str] = {
    "starter_cottage": r"house|cottage|home", "starter_brick_house": r"brick house",
    "starter_wooden_house": r"(?:wood|wooden|timber) house", "starter_cabin": r"(?:log )?cabin|hut|shack",
    "starter_villa": r"villa|mansion", "starter_glass_tower": r"(?:glass )?tower|skyscraper",
    "starter_apartments": r"building|apartments?(?: building)?|block of flats",
    "starter_office": r"office(?: building)?",
    "starter_shop": r"shop|store", "starter_warehouse": r"warehouse|factory",
    "starter_red_car": r"(?:red )?car|automobile|vehicle", "starter_blue_car": r"blue car",
    "starter_white_car": r"white car",
    "starter_broadleaf": r"(?:leafy )?tree", "starter_oak": r"oak(?: tree)?", "starter_birch": r"birch(?: tree)?",
    "starter_willow": r"(?:weeping )?willow(?: tree)?", "starter_poplar": r"poplar(?: tree)?",
    "starter_apple": r"(?:apple|fruit) tree", "starter_pine": r"pine(?: tree)?|fir(?: tree)?|christmas tree",
    "starter_palm": r"palm(?: tree)?", "starter_dead": r"(?:dead|bare) tree",
    "starter_streetlight": r"street\s?light|street\s?lamp|lamp\s?post", "starter_bench": r"(?:park )?bench",
    "starter_planter": r"planter|flower\s?pot", "starter_vending_machine": r"vending machine|fridge|refrigerator",
    "starter_dumpster": r"dumpster|trash can|garbage can", "starter_crate": r"(?:wooden )?(?:crate|box)|chest",
    "starter_billboard": r"billboard", "starter_neon_sign": r"neon sign",
    "piece_door": r"door", "piece_coin": r"(?:giant )?coin", "piece_block": r"(?:stone |cut )?block|cube|brick",
    "piece_barrel": r"barrel|keg|cask", "piece_ball": r"(?:beach )?ball", "piece_sign": r"sign\s?post|wooden sign",
    "piece_stone_golem": r"(?:stone )?golem",
    "piece_anvil": r"anvil", "piece_hammer": r"(?:war\s?|thor'?s\s|sledge\s?)?hammer|mallet",
    "piece_axe": r"(?:battle\s?|great\s?)?axe", "piece_sword": r"(?:(?:great|long|broad)\s?)?sword|excalibur",
    "piece_spear": r"spear|javelin|trident|harpoon", "piece_anchor": r"(?:ship'?s )?anchor",
    "piece_bell": r"(?:church )?bell", "piece_cannonball": r"cannon\s?ball|iron ball|wrecking ball|bowling ball",
}  # fmt: skip
_STORE = [(name, re.compile(rf"\b(?:{words})(?P<many>e?s)?(?![\w'-])", re.I)) for name, words in _IN_STORE.items()]
# These are shards, balls and rocks of an element when the sentence names one.
_OF_AN_ELEMENT = ("piece_ball", "piece_spear", "piece_block")

_COUNT = (
    r"(?:\d{1,2}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|some|many|a few"
    r"|a couple of|a dozen)"
)
_NUMBERS = {
    word: number
    for number, word in enumerate(
        ("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve")
    )
} | {"a": 1, "an": 1, "several": 5, "some": 3, "many": 8, "a few": 3, "a couple of": 2, "a dozen": 12, "": 1}
_MINE = r"(?:my|our|the|this|that|these|those|your)"
# How large it should be, next to how large it would be.
_LARGE = {
    r"gigantic|enormous|colossal|humongous|titanic": 3.2,
    r"giant|huge|massive|monstrous": 2.6,
    r"big|large|great|oversized|heavy": 1.6,
    r"small|little": 0.6,
    r"tiny|miniature|mini": 0.35,
}
_SIZES = [(re.compile(rf"\b(?:{words})\b", re.I), times) for words, times in _LARGE.items()]
_SIZE_WORDS = "|".join(_LARGE)
_MADE: tuple[tuple[Shown, str, str], ...] = (
    # Before its name, and after it.
    ("ghost", r"ghost(?:ly)?|spectral|phantom|ethereal|see-?through|transparent|haunted|spirit",
     r"(?:like|as) (?:an?\s+)?(?:ghosts?|phantoms?|spirits?)"),
    ("ice", r"ice|icy|frozen|frosty|frost|crystal|glass", r"ice|crystal|glass|frost"),
    ("fire", r"fire|fiery|burning|flaming|blazing|molten|lava|magma|glowing|red[\s-]?hot|hellish|infernal",
     r"fire|lava|magma|flames?|embers?"),
    ("stone", r"stone|rock|rocky|granite|marble|petrified|earthen", r"stone|rock|granite|marble|earth"),
)  # fmt: skip
_BEFORE = "|".join(before for _, before, _ in _MADE)
_COLORS = {
    "gold": "#d9a441", "golden": "#d9a441", "silver": "#c3c9cf", "bronze": "#9a6a38", "copper": "#b06a42",
    "red": "#b3372c",
    "green": "#3f8a4a", "blue": "#3568a8", "yellow": "#d9b73a", "orange": "#d07a2c", "purple": "#7a4aa8",
    "pink": "#d987a8",
    "black": "#26282b", "white": "#e9e9e4", "gray": "#8a8f94", "grey": "#8a8f94", "brown": "#7a5538",
}  # fmt: skip
_ADJECTIVE = (
    rf"(?:{_SIZE_WORDS}|{_BEFORE}|{'|'.join(_COLORS)}|falling|flying|rolling|spinning|sharp|shiny|rusty|old|new"
    r"|magic(?:al)?|deadly|beautiful|iron|steel|metal|wooden|very|really|single|whole|dark|bright|entire|nice"
    r"|cool|epic|mighty|powerful|summoned|conjured|enchanted)"
)
# "Throws an anvil", and "an anvil falls".
_OUT = (
    r"(?:throw(?:s|ing)?|hurl(?:s|ing)?|drop(?:s|ping)?|launch(?:es|ing)?|send(?:s|ing)?|shoot(?:s|ing)?|fire(?:s)?"
    r"|fling(?:s|ing)?|toss(?:es|ing)?|lob(?:s|bing)?|rain(?:s|ing)?|cast(?:s|ing)?|slam(?:s|ming)?|smash(?:es|ing)?"
    r"|raise(?:s)?|lift(?:s)?|roll(?:s|ing)?|swing(?:s|ing)?|land(?:s|ing)?|hit(?:s|ting)?|strike(?:s)?|crush(?:es|ing)?"
    r"|bring(?:s|ing)?(?:\s+down)?|summon(?:s|ing)?|conjure?(?:s|ing)?|spawn(?:s|ing)?|makes?|lets?|creates?"
    r"|generates?|unleash(?:es|ing)?|uses?|has|driv(?:es?|ing)|steer(?:s|ing)?|push(?:es|ing)?|ram(?:s|ming)?"
    r"|charg(?:es?|ing)|slid(?:es?|ing)|spins?)"
)
# What calls somebody to fight. An animal after one of these comes as a helper, and after one of those it's thrown.
_CALLS = re.compile(
    r"\b(?:summon|conjur|spawn|call|unleash|rais|bring|send|creat|generat|mak|ha)\w*\s+(?:(?:up|in|me|for me)\s+)?$",
    re.I,
)
_THROWS = re.compile(r"\b(?:throw|hurl|launch|drop|fling|toss|shoot|lob|rain|cast)\w*\s+(?:(?:down|up|out)\s+)?$", re.I)
_IN = (
    r"(?:falls?|falling|drops?|dropping|crash(?:es|ing)?|land(?:s|ing)?|fl(?:y|ies|ying)|rises?|rising|comes?|coming"
    r"|charges?|charging|drives?|driving|rolls?|rolling|runs?|running|rush(?:es|ing)?|races?|racing|rams?|ramming"
    r"|slides?|slams?|slamming|smash(?:es|ing)?|hits?|hitting|strikes?|bursts?|erupts?|shoots?|shooting|plunges?"
    r"|plummets?|hurtles?|drives?|ploughs?|plows?|gallops?|dives?|swoops?|tumbles?|spins?|goes|going|is thrown"
    r"|are thrown|is dropped|are dropped|attacks?|crush(?:es|ing)?|sails?|slices?|stabs?|appears?|emerges?|sprouts?"
    r"|grows?|shoots?\s+up|jumps?|leaps?|tramples?|trampling|bounces?|bouncing|skids?|pushes|knocks?|shatters?"
    r"|explodes?|lunges?|pounces?|stomps?|attacking|chas(?:es?|ing))"
)
_HURTS = re.compile(rf"^\s*(?:(?:that|which|to|and|will|it|they|should|must|,)\s+)*(?:\w+ly\s+)?{_IN}\b", re.I)
_SENT = re.compile(rf"\b{_OUT}\s+(?:(?:up|down|out|forth|me|for me|you|at once)\s+)?$", re.I)
_SPELL_OF = re.compile(r"\b(?:spell|attack|ability|power)s?\s+(?:(?:of|with|using|that is|called)\s+)?$", re.I)
# "Hits the enemy with an anvil", but not "a knight with a sword".
_WITH = re.compile(
    r"\b(?:hit|smash|crush|str[iu]k|attack|kill|bombard|hurt|damag|beat|bash|knock|pelt|bur[iy]|flatten|slam|squash)\w*"
    r"\s[^,.;]{0,40}\b(?:with|using|under|by)\s+$",
    re.I,
)
# It's whom the spell is for, or where it happens.
_AT = re.compile(
    r"\b(?:at|on|onto|into|against|towards?|to|over|near|by|beside|behind|under|from|around|in|hits?|hitting"
    r"|strikes?|attacks?|crush\w*|target\w*|enemy|burn\w*|freez\w*)\s+$",
    re.I,
)
# After it nothing may come that makes it something else: "dragon fire", "tree house", "car door".
_ENDS = re.compile(
    rf"^\s*(?:$|[,.;:!?)\"]|(?:spell|attack|ability|power|that|which|who|and|with|at|on|onto|from|to|towards?"
    rf"|into|of|made|out|over|above|under|below|through|for|when|where|whenever|while|as|like|in|by|down|up"
    rf"|straight|then|instead|so|it|they|will|should|must|has|have|is|are|\d|twice|onto|upon|after|before|each|every"
    rf"|every|about|tall|high|long|wide|called|named|ahead|forward|across|against|using|using|if|but|or|off"
    rf"|near|beside|around|behind|all|my|the|an?|this)\b|{_IN}\b)",
    re.I,
)
_UNIT = r"(?P<unit>m|met+(?:re|er)s?|mts?|ft|feet|foot|yards?)\b"
_KIND = re.compile(rf"\b(?P<made>{_BEFORE})\s+(?:spells?|attacks?|abilit\w+|powers?|magic)\b", re.I)
_MEASURE = [re.compile(pattern, re.I) for pattern in (
    rf"(?:\b(?:that|which|it|they)\s+)?(?:\b(?:is|are|measures?|of)\s+)?(?P<n>\d{{1,3}}(?:\.\d+)?)[\s-]*{_UNIT}[\s-]*"
    r"(?P<side>tall|high|in height|wide|across|in diameter|long|in length|big|large|in size)\b",
    rf"\b(?P<side>tall|height|high|wide|width|long|length|size)\s+(?:of\s+|is\s+|to\s+|=\s*)?(?P<n>\d{{1,3}}(?:\.\d+)?)[\s-]*{_UNIT}",
    r"\b(?P<n>\d{1,3}(?:\.\d+)?)[\s-]*(?P<unit>meter|metre|foot|m|ft)\b(?P<side>)")]  # fmt: skip
_LEAD = re.compile(
    rf"(?:\b(?P<count>{_COUNT})\s+|\b{_MINE}\s+)?(?P<ahead>\d[\d.]*[\s-]*(?:m|met\w+|ft|feet|foot|yards?)[\s-]*(?:tall|high|wide|long"
    rf"|big|large)?[\s,-]+)?(?P<words>(?:{_ADJECTIVE}[\s,-]+(?:and\s+)?)*)(?P<then>\d[\d.]*[\s-]*(?:m|met\w+|ft|feet|foot|yards?)"
    rf"[\s-]*(?:tall|high|wide|long|big|large)?[\s,-]+)?$",
    re.I,
)
_GOES: tuple[tuple[Goes, re.Pattern[str]], ...] = tuple((goes, re.compile(rf"\b(?:{words})\b", re.I))
                                                        for goes, words in (
    ("rise", r"(?:ris(?:es?|ing)|com(?:es?|ing)|burst(?:s|ing)?|break(?:s|ing)?|shoot(?:s|ing)?|erupt(?:s|ing)?"
             r"|emerg(?:es?|ing)|sprout(?:s|ing)?"
             r"|grow(?:s|ing)?|rais(?:es?|ing)|jump(?:s|ing)?)\b[\w\s]{0,24}?\b(?:up|(?:out of|from|from under"
             r"|from below|through)\s+(?:the\s+)?(?:ground|earth|floor|soil))"
             r"|ris(?:es?|ing)|erupt(?:s|ing)?|sprout(?:s|ing)?|emerg(?:es?|ing)|from\s+(?:below|beneath"
             r"|underneath)|out of the (?:ground|earth|floor)"
             r"|from (?:under )?the (?:ground|earth|floor)|under(?:neath)? (?:the|an|my) enemy"),
    ("fall", r"fall(?:s|ing)?|drop(?:s|ped|ping)?|rain(?:s|ing)?|from (?:the )?(?:sky|above|clouds?|heavens?|air)"
             r"|down on|plummet\w*|plung\w*"
             r"|crush(?:es|ing)?|lands?(?: on)?|dives?|swoops?|brings? down"),
    ("drive", r"driv(?:es?|ing)|charg(?:es?|ing)|roll(?:s|ing)?|run(?:s|ning)?|rush(?:es|ing)?|rac(?:es?|ing)"
              r"|ram(?:s|ming)?|slid(?:es?|ing)|plou?gh\w*|plow\w*"
              r"|gallop\w*|sail(?:s|ing)?|straight (?:ahead|forward|through)|through (?:the |all |every )?enem\w+"
              r"|in a straight line|over the ground|skid\w*"),
    ("throw", r"throw(?:s|n|ing)?|hurl\w*|launch\w*|shoot(?:s|ing)?|fling\w*|toss\w*|lob\w*|fl(?:y|ies|ying)"),
))  # fmt: skip


class Found(NamedTuple):
    """Something that a sentence sends out."""

    thing: Thing
    count: int | None
    start: int
    end: int
    # Whether the sentence says how large it is, and what it's made of.
    said: tuple[str, ...] = ()


class Said(NamedTuple):
    """A sentence with a stand-in where each thing was named, and the things by that stand-in."""

    text: str
    things: dict[str, Thing]
    # Of goes, shown and size: what the sentence says about the first of them.
    said: tuple[str, ...] = ()


NOTHING = Said("", {})
# What stands in for each of them. No word that anybody says.
STAND_INS = ("thingumone", "thingumtwo", "thingumthree")


def _objects(project: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in (project.get("preview") or {}).get("objects") or [] if item.get("kind") != "person"]


def _entries(project: dict[str, Any]) -> list[dict[str, Any]]:
    """What somebody made or brought, in this world's library or another's."""
    own = [*(project.get("asset_library") or {}).values(), *(project.get("created") or {}).values()]
    return [entry for entry in own if isinstance(entry, dict) and entry.get("recipe") and entry.get("kind") != "person"]


def _named_in(text: str, project: dict[str, Any], element: bool) -> list[tuple[int, int, dict[str, Any] | None, bool]]:
    """Each thing that a sentence names: from where to where, the thing, and whether it's an animal or a monster. The
    longest name counts where two lie over each other."""
    found: list[tuple[int, int, dict[str, Any] | None, bool]] = []
    stood = {str(item.get("label", "")).casefold(): item for item in reversed(_objects(project))}
    for label, item in stood.items():
        if len(label) > 2:
            # "My car" is the red car that stands there, and "a piano" the grand piano.
            names = {label, label.split()[-1]}
            for one in re.finditer(
                rf"\b(?:{'|'.join(map(re.escape, sorted(names, key=len, reverse=True)))})(?![\w'-])", text, re.I
            ):
                mine = re.search(rf"\b{_MINE}\s+(?:{_ADJECTIVE}\s+)*$", text[: one.start()], re.I)
                if mine or not _stored(one[0], element):
                    found.append((one.start(), one.end(), item, alive(item)))
    for entry in _entries(project):
        label = str(entry.get("label", ""))
        if len(label) > 2:
            found += [
                (one.start(), one.end(), object_of(entry), alive(object_of(entry)))
                for one in re.finditer(rf"\b{re.escape(label)}(?:e?s)?(?![\w'-])", text, re.I)
            ]
    for name, words in _STORE:
        if not (element and name in _OF_AN_ELEMENT):
            found += [
                (one.start(), one.end(), object_of(starters()[name]), name == "piece_stone_golem")
                for one in words.finditer(text)
            ]
    if one := named(text) or named(f"{text} | fights"):
        if one.end <= len(text):
            found.append((one.start, one.end, object_of(PIECES[f"piece_{one.kind}"]), True))
    # The first of them is the nearest to what was said: the world, then one's own, then the studio's.
    order = sorted(range(len(found)), key=lambda i: (found[i][0] - found[i][1], i))
    kept: list[tuple[int, int, dict[str, Any] | None, bool]] = []
    for i in order:
        start, end, *_ = found[i]
        if all(end <= other[0] or start >= other[1] for other in kept):
            kept.append(found[i])
    return sorted(kept, key=lambda each: each[0])


def _stored(words: str, element: bool) -> bool:
    return any(pattern.fullmatch(words) and not (element and name in _OF_AN_ELEMENT) for name, pattern in _STORE)


def _metres(found: re.Match[str]) -> float:
    unit = found["unit"].casefold()
    return float(found["n"]) * (0.3048 if unit[0] == "f" else 0.9144 if unit[0] == "y" else 1)


def measured(thing: Thing, found: re.Match[str]) -> Thing:
    """As tall, wide or long as somebody said, and as large as a whole that makes it."""
    side, (wide, tall, _) = (found["side"] or "").casefold(), thing.size
    now = tall if re.match(r"tall|hi|in he|he", side) else wide if re.match(r"wi|ac|in di", side) else max(thing.size)
    return scaled(thing, _metres(found) / now)


def goes_in(text: str) -> Goes | None:
    """How it gets there, when some words say so."""
    places = {goes: found.start() for goes, pattern in _GOES if (found := pattern.search(text))}
    # "Falls from the sky" and "shoots out of the ground" say more than "throws".
    return next((goes for goes in ("rise", "fall", "drive", "throw") if goes in places), None)


def shown_in(words: str) -> Shown | None:
    """What it's made of, from the words before its name."""
    return next((shown for shown, before, _ in _MADE if re.search(rf"\b(?:{before})\b", words, re.I)), None)


def _made_of(rest: str) -> tuple[Shown, int] | None:
    """What it's made of, from the words after its name, and how many letters say it."""
    of = r"\s*(?:(?:that is|which is|that's)\s+)?(?:made\s+)?(?:out\s+)?(?:of|from)\s+(?:pure\s+|solid\s+)?"
    for shown, _, behind in _MADE:
        if found := re.match(rf"\s*(?:{behind})\b" if shown == "ghost" else rf"{of}(?:{behind})\b", rest, re.I):
            return shown, found.end()
    return None


def usual_way(thing: Thing) -> Goes:
    """How it goes when nobody says it: what has wheels or legs comes over the ground, what is large falls."""
    if thing.body.kind == "vehicle" or alive({"prop_kind": thing.body.prop_kind}):
        return "drive"
    heavy = thing.body.prop_kind in ("anvil", "anchor", "bell") or thing.body.kind in ("building", "tree")
    return "fall" if heavy or max(thing.size) > 3.5 else "throw"


def _whole(text: str, spot: tuple[int, int, dict[str, Any] | None, bool]) -> Found:
    """A thing with all that is said around its name."""
    start, end, item, _ = spot
    thing, many = thing_of(item), bool(re.search(r"s$", text[start:end], re.I))
    many = many and not thing.label.casefold().endswith("s")
    # Right before its name: "three giant", "my golden", "a 10 meter tall".
    lead = _LEAD.search(text[:start])
    words, begins, near, large = lead["words"], lead.start(), None, None
    for part in ("ahead", "then"):
        near = near or (lead[part] and next((found for one in _MEASURE if (found := one.search(lead[part]))), None))
    many_said = (lead["count"] or "").casefold()
    count = int(many_said) if many_said.isdigit() else _NUMBERS[many_said] if many_said else None
    if many and (count is None or count == 1):
        count = 3
    shown = shown_in(words)
    # And right after it: "of ice", "4 meters tall".
    for _ in range(2):
        rest = text[end:]
        if shown is None and (made := _made_of(rest)):
            shown, end = made[0], end + made[1]
        elif near is None and (
            found := next(
                (found for one in _MEASURE[:2] if (found := re.match(rf"\s*,?\s*{one.pattern}", rest, re.I))), None
            )
        ):
            near, end = found, end + found.end()
    if color := next(iter(re.findall(rf"\b(?:{'|'.join(_COLORS)})\b", words, re.I)), None):
        thing = painted(thing, _COLORS[color.casefold()])
    if near:
        thing = measured(thing, near)
    else:
        large = next((times for pattern, times in _SIZES if pattern.search(words)), None)
        thing = scaled(thing, min(2.5, max(1.0, SEEN / max(thing.size))) * (large or 1.0))
    said = (*(["size"] if near or large else []), *(["shown"] if shown else []))
    return Found(thing.model_copy(update={"shown": shown or "itself"}), count, begins, end, said)


def _sent(text: str, one: Found, living: bool, already: bool) -> bool:
    """Whether a thing that a sentence names is what the spell sends out."""
    before, after = text[: one.start], text[one.end :]
    if re.search(r"\b(?:ship|boat|galleon)s?\b[^,.;]{0,30}$", before, re.I):
        # What a ghost ship shoots or carries isn't there yet, and the ship is.
        return False
    if not _ENDS.match(after) or _AT.search(before) and not _WITH.search(before):
        return False
    does = bool(_HURTS.match(after))
    if living:
        # One that is called comes to fight. One that flies at somebody, or is thrown, is what hits them.
        at = re.search(
            r"\b(?:at|into|onto|on|over|through|against|towards?)\b|\b(?:tramples?|rams?|attacks?|hits?|chases?)\b",
            after,
            re.I,
        )
        return bool(_THROWS.search(before) or _SPELL_OF.search(before) or does and at and not _CALLS.search(before))
    if does or _SENT.search(before) or _SPELL_OF.search(before) or _WITH.search(before):
        return True
    if re.match(r"\s+(?:spell|attack|ability|power)\b", after, re.I):
        return True
    # "Throws an anvil and a car", "drops 3 crates, 2 barrels".
    return already and bool(re.search(r"(?:\band|,|\bthen|\bplus)\s+$", before, re.I))


def read_things(text: str, project: dict[str, Any], element: bool = False) -> Said:
    """What a sentence about a spell sends out that isn't shards, balls, bolts, rocks, a ship or glass. `element` says
    whether it names one of those elements as well."""
    found: list[tuple[Found, bool]] = []
    for spot in _named_in(text, project, element):
        one = _whole(text, spot)
        if len(found) < len(STAND_INS) and _sent(text, one, spot[3], bool(found)):
            found.append((one, spot[3]))
    if not found:
        return NOTHING
    if kind := _KIND.search(text):
        # "A fire spell that throws a barrel": then it's the barrel that burns.
        shown = shown_in(kind["made"])
        found = [
            (
                one
                if "shown" in one.said
                else one._replace(thing=one.thing.model_copy(update={"shown": shown}), said=(*one.said, "shown")),
                living,
            )
            for one, living in found
        ]
    things: dict[str, Thing] = {}
    way: Goes | None = None
    said = found[0][0].said
    for at, (one, living) in enumerate(found):
        # What is said about each is between the one before it and the next.
        before = text[found[at - 1][0].end if at else 0 : one.start]
        after = text[one.end : found[at + 1][0].start if at + 1 < len(found) else len(text)]
        after = re.split(r"\b(?:and|then)\b|,", after)[0] if after.strip() else after
        way = goes_in(after) if _HURTS.match(after) else goes_in(f"{before} {after}") or way
        said = (*said, "goes") if way and not at else said
        goes = "drive" if living and way == "throw" and not _THROWS.search(before) else way or usual_way(one.thing)
        things[STAND_INS[at]] = one.thing.model_copy(update={"goes": goes})
    for stand_in, (one, _) in reversed(list(zip(STAND_INS, found, strict=False))):
        text = f"{text[: one.start]} {one.count or 1} {stand_in} {text[one.end :]}"
    text = _RUNS_AT.sub(r"\g<who> flies at ", text)
    return Said(re.sub(r"\s+", " ", text).strip(), things, said)


# How something alive comes at somebody, which is one way of flying at them to the rest of the reading.
_RUNS_AT = re.compile(
    rf"\b(?P<who>(?:{'|'.join(STAND_INS)})(?:\s+(?:that|which))?)\s+"
    r"(?:charg(?:es?|ing)|trampl(?:es?|ing)|chas(?:es?|ing)|stomps?|stomping|rams?|ramming|gallops?|pounces?|lunges?)\s+"
    r"(?:(?:at|through|over|into|onto|on|after|down|towards?)\s+)*",
    re.I,
)

# The noun that a sentence sends out, for the answer when there is no such thing.
_WANTED = [
    re.compile(pattern, re.I)
    for pattern in (
        r"\b(?:throw|hurl|drop|launch|shoot|fling|toss|lob|rain|slam|roll|swing|send|summon|conjure?|spawn|raise)"
        rf"(?:s|es|ing|ping)?\s+(?:{_COUNT}|{_MINE})\s+(?:{_ADJECTIVE}[\s,-]+(?:and\s+)?)*"
        r"(?P<what>[a-z][a-z'-]+(?:\s+[a-z'-]+)?)",
        rf"\b(?:{_COUNT}|{_MINE})\s+(?:{_ADJECTIVE}[\s,-]+(?:and\s+)?)*(?P<what>[a-z][a-z'-]+(?:\s+[a-z'-]+)?)\s+"
        r"(?:falls?|drops?|crash(?:es)?|lands?|rolls?|flies|charges?|runs?|gallops?|drives?|rams?|tramples?|slides?|stomps?"
        r"|attacks?|chases?|rises?|pounces?)\b",
    )
]
_NOBODY = re.compile(
    r"(?:spells?|attacks?|abilit\w+|powers?|magic|it|them|that|which|lot|bunch|shards?|bolts?|balls?|rocks?|missiles?"
    r"|projectiles?|pieces?|enem\w+|things?|something|anything)\b",
    re.I,
)
_NO_NOUN = re.compile(
    r"\s+(?:at|on|onto|from|to|that|which|and|with|in|into|over|when|for|down|up|through|towards?|made|of|per|is|are|as)\b.*$",
    re.I,
)
_LIKE = {  # Words for things that aren't here, and the nearest that are.
    r"piano|wardrobe|fridge|sofa|couch|table|chair|desk|bed|safe|washing machine|tv|television|oven|toilet|bathtub":
        ("crate", "vending machine"),
    r"rock|boulder|asteroid|comet|moon|planet|mountain|statue|pillar|column|gravestone|tombstone":
        ("block", "stone golem"),
    r"truck|bus|van|train|tank|plane|airplane|jet|helicopter|motorcycle|bike|bicycle|taxi|tractor|ambulance":
        ("red car", "white car"),
    r"knife|dagger|blade|katana|scythe|saw|chainsaw|scissors|needle|dart|arrow|lance|pitchfork": ("sword", "spear"),
    r"club|mace|pan|frying pan|bat|stick|guitar|shovel|wrench|banana": ("war hammer", "battle axe"),
    r"castle|church|pyramid|temple|windmill|lighthouse|school|bridge": ("cottage", "glass tower"),
    r"log|bush|mushroom|flower|cactus|pumpkin|carrot|watermelon|apple|pineapple|cheese|egg|pizza|cake|donut":
        ("barrel", "ball"),
    r"bomb|grenade|dynamite|missile|rocket|nuke|cannon|torpedo": ("cannonball", "barrel"),
}  # fmt: skip


def nothing_like(text: str, project: dict[str, Any]) -> str:
    """The answer to a sentence that sends out something the studio has no model of, or nothing when it names none."""
    what = next(
        (
            what
            for pattern in _WANTED
            for found in pattern.finditer(text)
            if not _NOBODY.match(what := _NO_NOUN.sub("", found["what"]).strip())
        ),
        "",
    )
    words = what.split()
    if len(words) > 1 and not any(re.search(rf"\b(?:{said})s?\b", what, re.I) for said in _LIKE):
        what = words[0]
    if len(what) < 3:
        return ""
    return missing(what, project)


def missing(what: str, project: dict[str, Any]) -> str:
    """That there is no such model, with the nearest that are there and how to get one."""
    near = next((names for said, names in _LIKE.items() if re.search(rf"\b(?:{said})(?:e?s)?\b", what, re.I)), ())
    if beast := without_body(what):
        near = tuple(name.replace("_", " ") for name in beast[1])
    have = {str(each.get("label", "")).casefold(): None for each in (*_entries(project), *_objects(project))}
    have |= {entry["label"].casefold(): None for entry in starters().values()}
    near = near or tuple(difflib.get_close_matches(what.casefold(), have, n=2, cutoff=0.7)) or ("crate", "anvil")
    one = what.casefold()
    article = "an" if one[0] in "aeiou" and not one.startswith(("uni", "eu")) else "a"
    listed = " or ".join(f"{'an' if name[0] in 'aeiou' else 'a'} {name}" for name in near)
    first = f"{'an' if near[0][0] in 'aeiou' else 'a'} {near[0]}"
    such = f"a spell where {first} charges at the enemy" if beast else f"a spell that drops {first}"
    return (
        f"I have no model of {article} {one}, so I changed nothing. The nearest I have is {listed}: "
        f'say "{such}". Or make one from a picture or bring your own model, under Add, '
        "and name it in the same sentence."
    )


_CHANGES = re.compile(
    r"\b(?:(?P<up>bigger|larger|taller|huge|giant|gigantic|enormous|big|large)|(?P<down>smaller|shorter|tiny|small|little))\b",
    re.I,
)
_TIMES = re.compile(
    r"\b(?:(?P<two>twice|double)|(?P<three>three times|triple)|(?P<half>half)|(?P<n>\d(?:\.\d+)?)\s*(?:times|x))\b",
    re.I,
)


def change_thing(text: str, old: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """A spell's thing as a sentence wants it from now on, or None when that says nothing about it, and the rest of the
    sentence."""
    thing, rest = Thing.model_validate(old), text
    for pattern in _MEASURE[:2]:
        if found := pattern.search(rest):
            thing, rest = measured(thing, found), f"{rest[: found.start()]} {rest[found.end() :]}"
            break
    else:
        if found := _CHANGES.search(rest):
            much = _TIMES.search(rest)
            times = (
                1.5
                if much is None
                else 2
                if much["two"]
                else 3
                if much["three"]
                else 2
                if much["half"]
                else float(much["n"])
            )
            thing = scaled(thing, times if found["up"] else 1 / times)
            for one in (found, much):
                rest = rest.replace(one[0], " ", 1) if one else rest
    if re.search(r"\b(?:as it is|like itself|normal again|its own (?:look|material|color)s?)\b", rest, re.I):
        thing = thing.model_copy(update={"shown": "itself"})
    for shown, before, behind in _MADE:
        words = {*before.split("|"), *behind.split("|")} if shown != "ghost" else {before}
        if found := re.search(
            rf"\b(?:(?:made\s+)?(?:out\s+)?(?:of|from|into|to|like|as|a|an)\s+)*(?:{'|'.join(words)})s?\b(?!\s+(?:the\s+)?enem)",
            rest,
            re.I,
        ):
            thing = thing.model_copy(update={"shown": shown})
            rest = f"{rest[: found.start()]} {rest[found.end() :]}"
            break
    for goes, pattern in _GOES[:3]:
        if found := pattern.search(rest):
            thing, rest = thing.model_copy(update={"goes": goes}), f"{rest[: found.start()]} {rest[found.end() :]}"
            break
    else:
        if found := re.search(
            r"\b(?:thrown|throw\w*|from my hands?|fl(?:y|ies|ying)(?!\s+(?:fast|slow)))\b", rest, re.I
        ):
            thing, rest = thing.model_copy(update={"goes": "throw"}), f"{rest[: found.start()]} {rest[found.end() :]}"
    if found := re.search(rf"\b(?:{'|'.join(_COLORS)})\b", rest, re.I):
        thing, rest = painted(thing, _COLORS[found[0].casefold()]), f"{rest[: found.start()]} {rest[found.end() :]}"
    new = thing.saved()
    return (None if new == Thing.model_validate(old).saved() else new), rest
