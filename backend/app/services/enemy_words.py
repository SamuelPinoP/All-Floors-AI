"""Sentences that make an enemy of something, and change what it does (#441).

"Make the chest an enemy that flies and throws stones", "the golem is weak to fire", "add a blind monster that hears
me". They are read exactly, with or without the local AI.
"""

from __future__ import annotations

import re
from typing import Any, NamedTuple

_MAKE = r"(?:please\s+)?(?:make|turn|let|have|set)\s+"
_TARGET = r"(?P<target>(?:the|this|that|my|all|every|both)\s+.+?|it|them|[A-Z][\w'-]*(?:\s+\d+)?)"
_HOW = r"(?:evil|angry|hostile|dangerous|mean|scary|strong|weak|fast|slow|flying|floating|hovering|crawling|blind|deaf)"
_FOE = rf"(?:an?\s+)?(?:{_HOW}\s+)*(?:enem(?:y|ies)|monsters?|foes?|hostile)"
_AT_ME = (r"(?:attack|hunt|chase|fight|kill|hurt|go(?:es)?\s+after|comes?\s+(?:for|after|at)|runs?\s+(?:at|after)"
          r"|charge(?:\s+at)?|ram)s?\s+(?:me|us|the\s+player|players|you)")
_REST = r"(?P<rest>(?:\s+|\s*,\s*)(?:that|which|who|and|with|but|so)\b.+)?"
# Somebody who is an enemy from now on.
_BECOMES = [re.compile(pattern, re.I) for pattern in (
    rf"{_MAKE}{_TARGET}\s+(?P<how>(?:into\s+|be\s+|become\s+)?{_FOE}){_REST}",
    rf"{_MAKE}{_TARGET}\s+(?P<how>{_AT_ME}){_REST}",
    rf"{_TARGET}\s+(?:should|must|will|is\s+going\s+to)\s+(?P<how>{_AT_ME}|be\s+{_FOE}){_REST}",
    rf"{_TARGET}\s+(?:is|are)\s+(?:now\s+)?(?P<how>{_FOE}){_REST}",
)]
# Or isn't one any more.
_PEACE = [re.compile(pattern, re.I) for pattern in (
    rf"(?:please\s+)?stop\s+{_TARGET}\s+(?:from\s+)?(?:attacking|hunting|chasing|fighting|hurting)(?:\s+(?:me|us|the\s+player))?",
    rf"{_MAKE}{_TARGET}\s+(?:stop\s+(?:attacking|hunting|chasing|fighting|hurting)(?:\s+(?:me|us|the\s+player))?"
    r"|friendly|peaceful|harmless|(?:not|no\s+longer)\s+an?\s+enemy)(?:\s+any\s?more)?",
    rf"{_TARGET}\s+(?:is|are)\s+(?:not|no\s+longer)\s+(?:an?\s+)?enem(?:y|ies)(?:\s+any\s?more)?",
)]
# A change to one that is there: read only when what it names is an enemy.
_CHANGES = [re.compile(pattern, re.I) for pattern in (
    rf"{_MAKE}{_TARGET}\s+(?P<how>(?:stronger|weaker|faster|slower|blind|deaf|weak|tough|immune|resistant|fly|float"
    r"|hover|crawl|creep|walk|throw|hurl|cast|shoot|strike|charge|run|hear|see|circle|keep|stay|also|more|able|only)\b.*)",
    r"(?:please\s+)?(?:give|lend)\s+" + _TARGET + r"\s+(?P<how>(?:an?\s+|the\s+)?(?:\w+\s+){1,2}(?:voice|sounds?))",
    rf"{_MAKE}{_TARGET}(?:'s)?\s+(?P<how>(?:sound|silent|quiet|mute|glow|voice|cracks|eyes)\b.*)",
    rf"{_TARGET}\s+(?P<how>(?:is|are|should|must|can|can't|cannot|flies|floats|crawls|walks|throws|casts|shoots|hears"
    r"|sees|charges)\b.+|flies|floats|crawls|walks)",
)]
_ELEMENTS = {
    "fire": r"fire\w*|flames?|burning|heat|lava|meteors?", "ice": r"ice|icy|icicles?|frost|cold|snow\w*|freezing",
    "lightning": r"lightning|thunder\w*|electric\w*|shocks?|bolts?",
}
# "Throws stones" is an attack of its own, so stone is only a spell where somebody says cast.
_STONE = r"stones?|rocks?|boulders?|earth"
_KINDS = {**_ELEMENTS, "stone": _STONE, "ghost": r"ghost\w*(?:\s+ships?)?"}
_NUMBER = r"(\d{1,5}(?:\.\d+)?)"
_METRES = r"\s*(?:m|met(?:er|re)s?)\b"
_MOVES = (
    ("fly", r"fl(?:y|ies|ying)|with\s+wings|in\s+the\s+air"),
    ("float", r"float(?:s|ing)?|hover(?:s|ing)?|glid(?:e|es|ing)"),
    ("crawl", r"crawl(?:s|ing)?|creep(?:s|ing)?|slither(?:s|ing)?|slid(?:e|es|ing)"),
    ("walk", r"walk(?:s|ing)?|hop(?:s|ping)?"),
)
_THROWS = r"(?:throw|hurl|toss|fling|lob|chuck)(?:s|es|ing)?"
_SHOOTS = r"(?:cast|shoot|throw|hurl|launch|fire|send|spit|breath|rain|call|summon)(?:s|es|ing|e)?"
_RUNS = (r"(?:charg(?:e|es|ing)|ram(?:s|ming)?|runs?\s+(?:at|into|after)|rush(?:es|ing)?"
         r"|(?:jump|leap|lunge|dive|swoop)(?:s|ing)?\s+(?:down\s+)?(?:at|on|onto|towards?)|pounc(?:e|es|ing)(?:\s+on)?)")
_STRIKES = (r"(?:strik(?:e|es|ing)|bit(?:e|es|ing)|hit(?:s|ting)?|punch(?:es|ing)?|smash(?:es|ing)?|claw(?:s|ing)?"
            r"|slam(?:s|ming)?)")
_THEM = r"(?:me|you|us|the\s+player|people)"
_STONES = r"(?:\s+(?:big\s+|large\s+|huge\s+)?(?:stones?|rocks?|boulders?|things|stuff))?"
_FROM = r"(?:\s+(?:at|from)\s+[\w\s]+?(?=\s+and\b|\s*$))?"
_CANT = r"(?:can't|cannot|can\s+not|doesn't|unable\s+to)"
# The least and the most of each, as `Foe` has them, or as far as anybody would want from a sentence.
_LIMITS = {"health": (1.0, 100_000.0), "speed": (0.0, 8.0), "strength": (0.0, 1000.0)}
_COUNTS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "eight": 8, "ten": 10}


# How it sounds, and how high that is.
_VOICES = (("none", r"silent(?:ly)?|quiet|mute|(?:mak(?:e|es|ing)|with)\s+no\s+(?:sounds?|noise)"),
           ("glass", r"sounds?\s+(?:more\s+)?like\s+(?:(?:cold|breaking|an?|the)\s+)*(?:glass|ice|ghosts?|wraiths?)"),
           ("beast", r"growls?|roars?|snarls?|sounds?\s+(?:more\s+)?like\s+(?:an?\s+)?"
                     r"(?:beast|lion|wolf|bear|animal|dragon)"),
           ("hiss", r"hisses|hiss|sounds?\s+(?:more\s+)?like\s+(?:an?\s+)?(?:snake|insect|lizard)"),
           ("dead", r"groans?|moans?|sounds?\s+(?:more\s+)?like\s+(?:an?\s+|the\s+)?(?:zombie|dead|skeleton)"),
           ("slime", r"gurgles?|bubbles|sounds?\s+(?:more\s+)?like\s+(?:slime|water|mud)"),
           ("metal", r"clanks?|rattles?|sounds?\s+(?:more\s+)?like\s+(?:metal|armor|iron|a\s+machine|a\s+robot)"),
           ("wood", r"creaks?|sounds?\s+(?:more\s+)?like\s+(?:wood|an?\s+(?:old\s+)?tree)"),
           ("bird", r"screech(?:es)?|shrieks?|sounds?\s+(?:more\s+)?like\s+(?:an?\s+)?(?:bird|eagle|bat)"),
           ("stone", r"sounds?\s+(?:more\s+)?like\s+(?:(?:grinding|falling|an?|the)\s+)*(?:stones?|rocks?|golems?)"))
_PITCHES = ((0.6, r"(?:very|much)\s+(?:deep(?:er)?|low(?:er)?)"), (0.8, r"deep(?:er)?|low(?:er)?"),
            (1.7, r"(?:very|much)\s+high(?:er)?|squeaky"), (1.3, r"high(?:er)?"))
# What glows in it.
_GLOW = re.compile(r"\b(?:glow(?:s|ing)?(?:\s+in)?|cracks|eyes)\s+(?:(?:in|glow|be)\s+)?(?P<color>[a-z]+)\b", re.I)


class Wanted(NamedTuple):
    """Whom a sentence is about, and what changes. `becomes` when it makes an enemy of them, None ends it."""

    target: str
    becomes: bool | None
    change: dict[str, Any]
    # Words about it that nothing here knows.
    left: str
    # What it does now comes on top of what it did before.
    also: bool = False
    # The color that it glows in from now on.
    glow: str | None = None


def _take(text: str, pattern: str) -> tuple[re.Match[str] | None, str]:
    found = re.search(rf"\b(?:{pattern})(?![\w'])", text, re.I)
    return found, f"{text[:found.start()]} {text[found.end():]}" if found else text


def _spell(words: str) -> dict[str, Any]:
    """The spell that "casts three fireballs in a high arc" names."""
    from app.services.spell_moves import read_moves

    known = (*_ELEMENTS.items(), ("stone", _STONE))
    element = next(kind for kind, said in known if re.search(rf"\b(?:{said})\b", words, re.I))
    attack: dict[str, Any] = {"how": "cast", "element": element}
    count = re.search(
        rf"\b(\d{{1,2}}|{'|'.join(_COUNTS)})\s+(?:\w+\s+)?\w*(?:balls?|shards?|bolts?|spears?|icicles?|meteors?|strikes?|rocks?|stones?|boulders?)\b",
        words, re.I)
    if count:
        number = int(count[1]) if count[1].isdigit() else _COUNTS[count[1].casefold()]
        attack["count"] = min(20, max(1, number))
    moves, _ = read_moves(words)
    if moves:
        attack["moves"] = moves
    return attack


def _read(how: str, rest: str) -> tuple[dict[str, Any], str]:
    """Everything that some words say about an enemy, and the words that say nothing known."""
    text, change, attacks = f" {how} {rest} ", {}, []
    for voice, pattern in _VOICES:
        found, text = _take(text, pattern)
        if found:
            change["voice"] = voice
            break
    for pitch, pattern in _PITCHES:
        said = r"(?:voices?|sounds?)"
        found = re.search(rf"\b(?:{pattern})\s+{said}\b|\b{said}\s+(?:{pattern})\b", text, re.I)
        if found:
            change["pitch"] = pitch
            text = f"{text[:found.start()]} {text[found.end():]}"
            break
    # What hurts it, before fire and ice are something it casts.
    for name, said in (("weak", r"(?:very\s+)?(?:weak|vulnerable|allergic)\s+(?:to|against)|(?:hates|fears)"),
                       ("tough", r"(?:immune|resistant|tough|strong|protected)\s+(?:to|against|from)")):
        found = re.search(rf"\b(?:{said})\s+((?:(?:the|and|or|,|{'|'.join(_KINDS.values())})\s*)+)", text, re.I)
        if found:
            kinds = [kind for kind, words in _KINDS.items() if re.search(rf"\b(?:{words})\b", found[1], re.I)]
            if kinds:
                change[name] = kinds
                text = f"{text[:found.start()]} {text[found.end():]}"
    for name, off, far in (("notice", rf"blind|{_CANT}\s+see(?:\s+(?:{_THEM}|anything))?", r"sees?|notices?|spots?"),
                           ("hears", rf"deaf|{_CANT}\s+hear(?:\s+(?:{_THEM}|anything))?", r"hears?|listens?")):
        found, text = _take(text, off)
        if found:
            change[name] = 0.0
            if name == "notice":
                # Somebody who can't see finds nobody, unless they hear them.
                change.setdefault("hears", 12.0)
            continue
        found = re.search(rf"\b(?:{far})\s+(?:{_THEM}\s+)?(?:walk\s+)?(?:from|within|at|up\s+to)\s+{_NUMBER}{_METRES}"
                          r"(?:\s+away)?", text, re.I)
        if found:
            change[name] = min(200.0, float(found[1]))
            text = f"{text[:found.start()]} {text[found.end():]}"
        elif name == "hears" and (
                found := re.search(rf"\b(?:{far})\b(?:\s+(?:{_THEM}|steps|footsteps|well))*", text, re.I)):
            change[name] = 12.0
            text = f"{text[:found.start()]} {text[found.end():]}"
    found = re.search(rf"\b(?:keeps?|stays?)\s+(?:about\s+)?{_NUMBER}{_METRES}(?:\s+(?:away|off))?"
                      rf"(?:\s+from\s+{_THEM})?", text, re.I)
    if found:
        change["keeps"] = min(40.0, float(found[1]))
        text = f"{text[:found.start()]} {text[found.end():]}"
    else:
        found, text = _take(text, r"(?:circl(?:e|es|ing)|keeps?\s+(?:its|their)\s+distance)"
                                  rf"(?:\s+(?:around\s+|from\s+)?{_THEM})?")
        if found:
            change["keeps"] = 9.0
    for name, pattern in (("health", rf"(?:with\s+|has\s+|have\s+)?{_NUMBER}\s*(?:health|hp|life|hit\s*points?)"),
                          ("speed", rf"(?:with\s+|at\s+)?(?:a\s+speed\s+of\s+)?{_NUMBER}\s*"
                                    r"(?:m/s|met(?:er|re)s?\s+(?:per|a)\s+second)"),
                          ("strength", rf"(?:takes?|does|deals?)\s+{_NUMBER}\s*(?:%|percent|damage|health)?")):
        found, text = _take(text, pattern)
        if found:
            least, most = _LIMITS[name]
            change[name] = min(most, max(least, float(found[1])))
    found, text = _take(text, r"(?:shoot(?:s|ing)?|fir(?:es?|ing)|attacks?\s+with|throws?)\s+(?:\w+\s+)?arrows?"
                              rf"(?:\s+(?:at|from)\s+{_THEM})?")
    if found:
        attacks.append({"how": "throw", "thrown": "arrow"})
    # A spell before a stone: "throws fireballs" is one.
    kinds = "|".join(_ELEMENTS.values())
    while found := re.search(
            rf"\b{_SHOOTS}\s+(?:(?!and\b|but\b)[\w-]+\s+){{0,3}}?(?:{kinds})\b[^,;]*?"
            r"(?=\s+(?:and|but|that|which)\s|[,;]|\s*$)", text, re.I):
        attacks.append(_spell(found[0]))
        text = f"{text[:found.start()]} {text[found.end():]}"
    found, text = _take(text, rf"(?:casts?|casting|summons?|calls?)\s+(?:[\w-]+\s+){{0,3}}?(?:{_STONE})"
                            r"(?:\s+(?:spells?|magic))?(?:\s+in\s+[^,;]*?(?=\s+(?:and|but)\s|[,;]|\s*$))?")
    if found:
        attacks.append(_spell(found[0]))
    for name, more, less in (
            ("strength", r"(?:much\s+)?stronger|strong|more\s+dangerous|(?:hits?|strikes?|bites?|punch(?:es)?|kicks?)"
                         r"\s+(?:very\s+|really\s+|much\s+)?hard(?:er)?", r"(?:much\s+)?weaker|weak|harmless"),
            ("speed", r"(?:much\s+)?faster|fast|quick(?:er)?", r"(?:much\s+)?slower|slow")):
        for times, pattern in ((1.6, more), (1 / 1.6, less)):
            found, text = _take(text, pattern)
            if found and name not in change:
                change[name] = ("times", times)
    for name, pattern in (("throw", _THROWS + _STONES + _FROM), ("charge", rf"{_RUNS}(?:\s+(?:at\s+)?{_THEM})?"),
                          ("strike", rf"{_STRIKES}(?:\s+{_THEM})?")):
        found, text = _take(text, pattern)
        if found:
            attacks.append({"how": name})
    if attacks:
        change["attacks"] = attacks[:4]
    for name, pattern in _MOVES:
        found, text = _take(text, pattern)
        if found:
            change["moves"] = name
            break
    return change, _left(text)


_KNOWN = re.compile(
    r"\b(?:as\s+well|too|an?|the|that|which|who|it|its|they|them|and|with|but|so|also|is|are|be|become|into|should|must|will|can|to|at|me|us|you|player|players"
    r"|now|very|really|only|able|more|makes?|enem(?:y|ies)|monsters?|foes?|hostile|evil|angry|dangerous|mean|scary"
    r"|attacks?|hunts?|chases?|fights?|kills?|hurts?|go(?:es)?|comes?|after|for|runs?|from|away|around|of|in|on|by"
    r"|flying|when|close|near|far|afar|player's|going)\b", re.I)


def _left(text: str) -> str:
    words = re.findall(r"[A-Za-z][\w'-]{2,}", _KNOWN.sub(" ", text))
    return " ".join(list(dict.fromkeys(words))[:5])


def enemy_wanted(text: str) -> Wanted | None:
    """What a sentence says about somebody who attacks the player, or None when it isn't about that."""
    text = re.sub(r"\s+", " ", text).strip(" .!?")
    if len(text) > 300:
        return None
    for pattern in _PEACE:
        if found := pattern.fullmatch(text):
            return Wanted(found["target"], None, {}, "")
    for pattern in _BECOMES:
        if found := pattern.fullmatch(text):
            return Wanted(found["target"], True, *_read(found["how"], found["rest"] or ""))
    from app.services.spell_looks import GLOWS

    for pattern in _CHANGES:
        if found := pattern.fullmatch(text):
            how, glow = found["how"], None
            if (lit := _GLOW.search(how)) and lit["color"].casefold() in GLOWS:
                how, glow = f"{how[:lit.start()]} {how[lit.end():]}", GLOWS[lit["color"].casefold()]
            change, left = _read(how, "")
            also = bool(re.search(r"\b(?:also|as well|too|can)\b", found["how"], re.I))
            return Wanted(found["target"], False, change, left, also, glow) if change or glow else None
    return None


def changed(foe: dict[str, Any], change: dict[str, Any], *, also: bool = False) -> dict[str, Any]:
    """An enemy's part after that. `also` keeps what it did before beside a new attack."""
    usual = {"health": 300.0, "speed": 1.7, "strength": 18.0}
    out = dict(foe)
    for name, value in change.items():
        if isinstance(value, tuple):
            out[name] = round(min(_LIMITS[name][1], (out.get(name) or usual[name]) * value[1]), 2)
        elif name == "attacks" and also:
            out[name] = [*value, *(each for each in out.get(name) or [{"how": "strike"}]
                                   if each["how"] not in {new["how"] for new in value})][:4]
        else:
            out[name] = value
    for name, other in (("weak", "tough"), ("tough", "weak")):
        if name in change and out.get(other):
            out[other] = [kind for kind in out[other] if kind not in change[name]]
            if not out[other]:
                del out[other]
    return out


_ADDED = re.compile(
    rf"(?P<add>(?:please\s+)?(?:add|create|make|put|place|spawn)\s+(?:me\s+)?(?:(?:an?|one|two|three|four|five|six|eight|ten|\d+)\s+)?)"
    rf"(?P<before>(?:{_HOW}\s+)*)(?P<name>[\w'-]+(?:\s+[\w'-]+){{0,3}}?)"
    r"(?:(?:\s+|\s*,\s*)(?:that|which|who|with|and)\s+(?P<how>.+))?", re.I)


def enemy_added(text: str) -> tuple[str, str] | None:
    """A sentence that adds somebody who attacks the player: the sentence without that, and how they do it."""
    found = _ADDED.fullmatch(re.sub(r"\s+", " ", text).strip(" .!?"))
    if not found or len(text) > 300:
        return None
    how = " ".join(part for part in (found["before"].strip(), found["how"]) if part)
    change, left = _read(how, "")
    is_foe = re.fullmatch(r"(?:stone\s+)?(?:enem(?:y|ies)|monsters?|foes?|golems?|wraiths?|ghosts?)",
                          found["name"], re.I)
    if left or not how or not (is_foe or "attacks" in change or re.search(rf"\b{_AT_ME}", how, re.I)
                               or re.search(r"\benem(?:y|ies)\b", how, re.I)):
        return None
    return f"{re.sub(r'^(please )?(create|make|spawn)( me)?', 'add', found['add'], flags=re.I)}{found['name']}", how


def read_about(words: str) -> tuple[dict[str, Any], str]:
    """Everything that some words say about an enemy, and the words that say nothing known."""
    return _read(words, "")


def foe_of(text: str | None) -> dict[str, Any]:
    """The enemy that a few words describe, like "flies and throws stones". What isn't understood is left out."""
    return changed({}, _read(text, "")[0]) if text else {}


def _listed(words: list[str]) -> str:
    return " and ".join([", ".join(words[:-1]), words[-1]] if len(words) > 1 else words)


def foe_in_words(foe: dict[str, Any]) -> str:
    """What an enemy does, like "flies, throws stones and casts fire", with what hurts it more or less."""
    moves = {"float": "floats", "fly": "flies", "crawl": "crawls"}.get(foe.get("moves") or "", "walks")
    does = {"strike": "strikes", "charge": "runs at you", "throw": "throws stones"}
    attacks = foe.get("attacks") or [{"how": "strike"}]
    said = [moves, *dict.fromkeys(
        "shoots arrows" if each.get("thrown") == "arrow" else
        does.get(each["how"], f"casts {each.get('element') or 'fire'}") for each in attacks)]
    if not foe.get("notice", 22):
        said.append("can't see")
    if foe.get("hears"):
        said.append("hears you")
    if foe.get("keeps"):
        said.append("circles you")
    if foe.get("voice") == "none":
        said.append("makes no sound")
    if weak := foe.get("weak"):
        said.append(f"is weak to {_listed(weak)}")
    if tough := foe.get("tough"):
        said.append(f"hardly feels {_listed(tough)}")
    return _listed(said)
