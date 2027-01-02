"""How loud and how high the sounds of a world are, by kind and one by one (#98)."""

from __future__ import annotations

import math
import re
from collections.abc import Iterable
from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field

from app.schemas import Nature
from app.services.own_sounds import Take

Kind = Literal["steps", "nature", "things", "fights"]
Sound = Literal[
    "step-grass", "step-sand", "step-stone", "step-snow", "step-wood", "step-water", "run", "swim", "landing",
    "wind", "leaves", "stream", "shore", "rain", "crickets", "bird", "thunder",
    "door", "lift", "coin", "win", "use", "bell", "fire", "fountain", "machine",
    "knock-wood", "knock-metal", "knock-stone", "knock-soft", "ice", "fireball", "lightning", "golem", "creature",
    "arrow", "hurt",
]
Heard = Kind | Sound
# What goes on by itself in a world. A new one is quiet until somebody asks for it (#522).
NATURE: tuple[Nature, ...] = get_args(Nature)
KINDS: tuple[Kind, ...] = ("steps", "nature", "things", "fights")
# The sounds that come in several sets, with the start of their files' names. A world starts with the first set.
SoundSet = Literal["clear", "soft", "deep", "trainers", "boots", "barefoot", "breeze", "open", "gusts"]
SETS: dict[str, tuple[str, tuple[SoundSet, ...]]] = {
    "swim": ("water", ("clear", "soft", "deep")), "run": ("run", ("trainers", "boots", "barefoot")),
    "wind": ("wind", ("breeze", "open", "gusts")),
}
_FIRST = {of: sets[0] for of, (_, sets) in SETS.items()}
LOUDEST, STEP = 2, 0.05
# What people call each of them. The first that fits counts.
_CALLED: tuple[tuple[str, str, str], ...] = (
    ("step-grass", r"(?:foot)?steps? (?:on|in) (?:the )?(?:grass|earth)", "steps on grass"),
    ("step-sand", r"(?:foot)?steps? (?:on|in) (?:the )?sand", "steps on sand"),
    ("step-stone", r"(?:foot)?steps? on (?:the )?(?:stones?|rocks?|roads?|streets?|paving)", "steps on stone"),
    ("step-snow", r"(?:foot)?steps? (?:on|in) (?:the )?snow", "steps on snow"),
    ("step-wood", r"(?:foot)?steps? on (?:the )?(?:wood|boards|planks)", "steps on wood"),
    ("step-water", r"(?:foot)?steps? (?:in|through) (?:the )?water", "steps in water"),
    ("run", r"running|(?:foot)?steps? (?:when|while) (?:i am |i'm |i )?run(?:ning)?", "running"),
    ("swim", r"swimm(?:ing|er)|wading|splash(?:es|ing)?", "swimming and splashes"),
    ("steps", r"(?:foot ?)?steps?|walking|feet", "steps"),
    ("landing", r"landings?", "landings"),
    ("music", r"music|song|melody|tune", "music"),
    ("nature", r"nature|ambien(?:ce|t)|surroundings|background", "nature"),
    ("wind", r"wind", "wind"), ("leaves", r"leaves|rustling", "leaves"), ("rain", r"rain", "rain"),
    ("stream", r"streams?|rivers?|water", "stream"), ("shore", r"waves|sea|shore|ocean|beach", "waves"),
    ("crickets", r"crickets?|insects", "crickets"), ("bird", r"birds?|birdsong", "birds"),
    ("fireball", r"fire ?balls?|fire spells?", "fire spells"),
    ("lightning", r"lightning", "lightning"),
    ("thunder", r"thunder", "thunder"), ("door", r"doors?", "doors"), ("lift", r"lifts?|elevators?", "lifts"),
    ("coin", r"coins?", "coins"), ("bell", r"bells?", "bells"), ("fire", r"fires?", "fires"),
    ("fountain", r"fountains?", "fountains"), ("machine", r"machines?|motors?|engines?", "machines"),
    ("golem", r"golems?", "golems"), ("arrow", r"arrows?|bows?", "arrows"),
    ("creature", r"creatures?|monsters?|animals?|beasts?|growls?|growling|roars?|roaring", "animals and monsters"),
    ("ice", r"ice", "ice"),
    ("fights", r"fights?|battles?|fighting|spells?", "fights"), ("things", r"things|objects", "things"),
)
_NAME = {of: name for of, _, name in _CALLED} | {
    "win": "sound of the finish", "use": "clicks", "hurt": "hits you take",
    "knock-wood": "knocks on wood", "knock-metal": "knocks on metal", "knock-stone": "knocks on stone",
    "knock-soft": "soft knocks",
}


class Own(BaseModel):
    """What somebody changed about a kind of sound, or about a single one. 1 is how it came."""

    model_config = ConfigDict(extra="forbid")

    volume: float = Field(default=1, ge=0, le=LOUDEST, allow_inf_nan=False)
    pitch: float = Field(default=1, ge=0.5, le=2, allow_inf_nan=False)
    # Recordings that are heard in place of the studio's own, in turn.
    takes: list[Take] = Field(default_factory=list, max_length=64)
    # Which set of the studio's own is heard, for sounds that have several.
    set: SoundSet | None = None

    def saved(self) -> dict[str, Any]:
        empty = {name for name in ("takes", "set") if not getattr(self, name)}
        return self.model_dump(exclude=empty or None)


def with_sound(preview: dict[str, Any], of: str, volume: float | None, by: float | None,
               pitch: float | None, takes: list[Take] | None = None,
               chosen: SoundSet | None = None) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The sounds and the music of a world after a change. `by` counts from how loud something is now."""
    sound, music = dict(preview.get("sound") or {}), preview.get("music")

    def level(now: float) -> float:
        if volume is not None:
            return volume
        if by is None:
            return now
        # In the steps that the sliders have, and always by one of them at least.
        steps = round(now * by / STEP)
        steps = min(steps, math.ceil(now / STEP) - 1) if by < 1 else max(steps, math.floor(now / STEP) + 1)
        return round(min(LOUDEST, max(0, steps * STEP)), 2)

    if of in ("music", "everything"):
        if music:
            music = {**music, "volume": level(music.get("volume", 1))}
        elif of == "music":
            raise ValueError("This world has no music yet. Say \"Add music\", or choose a piece in the Sound panel.")
    for name in KINDS if of == "everything" else () if of == "music" else (of,):
        now = Own.model_validate(sound.get(name) or {})
        sound[name] = Own(volume=level(now.volume), pitch=now.pitch if pitch is None else pitch,
                          takes=now.takes if takes is None else takes,
                          set=now.set if chosen is None else None if chosen == _FIRST.get(of) else chosen).saved()
    if of in ("nature", "everything") and level(0) and silent(sound):
        # Somebody turns nature up in a world where none of it is heard, so they want to hear it.
        for name in NATURE:
            sound[name] = {**sound[name], "volume": 1}
    return {name: own for name, own in sound.items() if own != {"volume": 1, "pitch": 1}}, music


def with_nature(preview: dict[str, Any], of: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The sounds of a world once a sound of nature can be heard in it, or all of them."""
    sound = dict(preview.get("sound") or {})
    for name in ("nature", *(NATURE if of == "nature" else (of,))):
        now = Own.model_validate(sound.get(name) or {})
        sound[name] = (now if now.volume else now.model_copy(update={"volume": 1})).saved()
    return {name: own for name, own in sound.items() if own != {"volume": 1, "pitch": 1}}, preview.get("music")


def silent(sound: dict[str, Any]) -> bool:
    """Whether nothing of nature is heard, because each of its sounds is off."""
    return all((sound.get(name) or {}).get("volume") == 0 for name in NATURE)


def quiet_but_for(asked: Iterable[str]) -> dict[str, Any]:
    """The sounds of a new world: steps and what things do, and of nature only what was asked for."""
    asked = set(asked)
    return {name: {"volume": 0, "pitch": 1} for name in NATURE if name not in asked}


# Words that are about hearing, and those that name a sound by themselves.
_HEARD = re.compile(r"\b(?:sounds?|hear|heard|listen|noises?|audio|ambien(?:t|ce)|soundscape)\b", re.I)
_SINGS = re.compile(r"\bbird ?songs?\b|\bbirds? (?:that (?:are )?|which )?(?:sing(?:s|ing)?|chirp(?:s|ing)?)"
                    r"|\b(?:singing|chirping) birds?|\bchirping crickets|\bcrickets? (?:that )?chirp(?:s|ing)?"
                    r"|\b(?:howling|whistling) wind|\brustling leaves", re.I)
_ALL_OF_IT = re.compile(r"\b(?:nature|natural|ambient|environment(?:al)?|background|outdoor) (?:sounds?|noises?|audio)"
                        r"|\bsounds? of nature|\bambience|\bsoundscape", re.I)


def asked_for(prompt: str) -> list[str]:
    """The sounds of nature that somebody asks for in a prompt: "a beach with the sound of waves"."""
    asked: set[str] = set()
    for part in re.split(r"[.;!?\n]|, (?=with\b|and\b)", prompt):
        if _ALL_OF_IT.search(part):
            return list(NATURE)
        said = _HEARD.search(part)
        named = part[said.start():] if said else " ".join(_SINGS.findall(part))
        if said and re.search(r"\b(?:no|without|quiet|silent|mute)\b", part[: said.end()], re.I):
            continue
        asked |= {of for of, pattern, _ in _CALLED if of in NATURE and re.search(rf"\b(?:{pattern})\b", named, re.I)}
        asked |= {of for of, pattern, _ in _CALLED if of in NATURE and any(
            re.search(rf"\b(?:{pattern})\b", found[0], re.I) for found in _SINGS.finditer(part))}
    return [name for name in NATURE if name in asked]


def without_file(preview: dict[str, Any], file: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The sounds and the music of a world once a file is gone from it."""
    sound, music = {}, preview.get("music")
    for name, saved in (preview.get("sound") or {}).items():
        own = Own.model_validate(saved)
        own.takes = [take for take in own.takes if take.file != file]
        if own != Own():
            sound[name] = own.saved()
    return sound, None if ((music or {}).get("take") or {}).get("file") == file else music


_THE = r"(?:the |my |all |of |player's )*"
_X = (r"(?P<before>(?:the |my )?(?:volume|sounds?|noises?) (?:of|from) )?" + _THE
      + r"(?P<x>[a-z' ]+?)(?P<loud>(?: sounds?| noises?| volume)*)")
_HOW = (r"(?P<much>much |a lot |way |far |a (?:little|bit) |slightly |even )?"
        r"(?P<how>quieter|softer|less loud|louder|quiet|loud|silent)")
_EAR = {"quieter": 0.7, "softer": 0.7, "less loud": 0.7, "quiet": 0.7, "louder": 1.35, "loud": 1.35, "silent": 0}
_PATTERNS = (
    re.compile(rf"(?:make|turn|keep|get) {_X} {_HOW}", re.I),
    re.compile(rf"(?P<verb>mute|silence) {_X}", re.I),
    re.compile(rf"(?P<verb>turn down|turn up|lower|reduce|decrease|raise|increase|boost) {_X}"
               r"(?P<much> a (?:little|bit)| a lot| slightly)?", re.I),
    re.compile(rf"turn {_X} (?P<verb>down|up)(?P<much> a (?:little|bit)| a lot| slightly)?", re.I),
    re.compile(rf"(?:set|put|turn|make|lower|raise|reduce|increase)? ?{_X} (?:to|at) (?P<to>\d{{1,3}}) ?(?:%|percent)",
               re.I),
    re.compile(rf"(?:i think |i find )?{_X} (?:is|are|sounds?) (?P<much>much |way |a (?:little|bit) )?too "
               r"(?P<bad>loud|high|quiet|soft|low)", re.I),
    re.compile(rf"i (?:can ?not|can't|can hardly|hardly) hear {_X}", re.I),
)


# "Add birds", "I want to hear the wind", "turn on the sound of rain", and the other way round.
_BRING = re.compile(
    r"(?:add|play|put in|bring in|turn on|switch on|give me|i want|i(?:'d| would) like|let me hear|let us hear|start)"
    r"(?: to hear)? (?:some |the |a |more |back )*(?P<loud>(?:sounds?|noises?) of )?(?:the |some )?"
    r"(?P<x>[a-z' ]+?)(?P<also>(?: sounds?| noises?)?)(?: (?:back )?on| back)?", re.I)
_TAKE = re.compile(
    r"(?:remove|stop|turn off|switch off|take away|get rid of|no more|no|i don't want(?: to hear)?)(?: the| any)? "
    r"(?P<loud>(?:sounds?|noises?) of )?(?:the )?(?P<x>[a-z' ]+?)(?P<also>(?: sounds?| noises?)?)", re.I)
_SWITCH = re.compile(r"(?:turn|switch) (?:the )?(?P<loud>(?:sounds?|noises?) of )?(?:the )?(?P<x>[a-z' ]+?)"
                     r"(?P<also>(?: sounds?| noises?)?) (?:back )?(?P<to>on|off)", re.I)
# These are nothing but a sound here. "Add rain" is about the weather, and "add a river" about the land.
_ONLY_HEARD = ("bird", "crickets", "wind", "nature")

# "Use the soft water sounds", "run in boots", "change the wind sound to gusts". What people call each set.
_CHOICES: dict[str, tuple[str, dict[str, str]]] = {
    "swim": (r"(?:water|swimming|splash(?:es|ing)?|wading)(?: sounds?)?", {
        "clear": "clear", "soft": "soft", "deep": "deep"}),
    "run": (r"(?:running|run|sprinting)(?: sounds?| steps?)?", {
        "trainers": r"trainers?|sneakers?|running shoes?|shoes?", "boots": r"boots?",
        "barefoot": r"barefoot|bare feet"}),
    # Without the word "sound", a soft wind is weather.
    "wind": (r"wind sounds?|sounds? of (?:the )?wind", {
        "breeze": r"soft breeze|breeze|soft|gentle|calm", "open": r"open land|open|wide",
        "gusts": r"gusts?(?: around a house)?|gusty"}),
}


def _set_wanted(text: str) -> dict[str, Any] | None:
    for of, (what, sets) in _CHOICES.items():
        for chosen, called in sets.items():
            ways = [rf"(?:use|choose|pick|switch to|give me|i want) (?:the )?(?:{called}) (?:for )?(?:the )?(?:{what})",
                    rf"(?:set|switch|change) (?:the )?(?:{what}) to (?:the )?(?:{called})(?: set| ones?| sounds?)?"]
            if of == "run":
                ways.append(rf"(?:let me )?run (?:in |with )?(?:{called})")
            if any(re.fullmatch(way, text, re.I) for way in ways):
                return {"type": "set_sound", "of": of, "set": chosen}
    return None


_SET_NAMES = {"trainers": "running shoes", "barefoot": "bare feet", "breeze": "soft breeze", "open": "open land"}


def left_out(sound: dict[str, Any]) -> set[str]:
    """The files of the sets that a world didn't choose. A game doesn't need them."""
    return {f"{start}-{one}.mp3" for of, (start, sets) in SETS.items() for one in sets
            if one != ((sound.get(of) or {}).get("set") or sets[0])}


def name_of(of: str) -> str:
    """What a sound is called in an answer."""
    return _NAME[of]


def what_is(words: str) -> str | None:
    """The sound, or the kind of sounds, that some words mean."""
    return next((of for of, pattern, _ in _CALLED if re.fullmatch(pattern, words.strip(), re.I)), None)


def sound_wanted(text: str) -> dict[str, Any] | None:
    """The change that a sentence asks for, such as "make the steps quieter", or None when it isn't about sound."""
    text = re.sub(r"\s+", " ", re.sub(r"^(?:please|can you|could you)\s+", "", text.strip(), flags=re.I))
    if chosen := _set_wanted(text):
        return chosen
    for pattern in (_BRING, _TAKE, _SWITCH):
        if not (found := pattern.fullmatch(text)):
            continue
        volume = 1 if pattern is _BRING or pattern is _SWITCH and found["to"].casefold() == "on" else 0
        plainly = bool(found["loud"] or found["also"] or " hear" in text.casefold())
        of = what_is(found["x"])
        if of is None and plainly and re.fullmatch(r"natural|all|outdoor", found["x"], re.I):
            of = "nature"
        if of in (*NATURE, "nature") and (plainly or of in _ONLY_HEARD and (volume or of != "wind")):
            return {"type": "set_sound", "of": of, **({"on": True} if volume else {"volume": 0})}
    for pattern in _PATTERNS:
        found = pattern.fullmatch(text)
        if not found:
            continue
        got = {name: (value or "").strip().casefold() for name, value in found.groupdict().items()}
        words = got["x"]
        ear = bool(got["loud"] or got["before"])
        of = what_is(words)
        if of is None and re.fullmatch(r"sounds?|volume|noises?|everything", words, re.I):
            of, ear = "everything", True
        if of is None:
            continue
        # "Lower the wind" may be about the weather, and "raise the steps" about stairs.
        plainly = got.get("how") or got.get("verb") in ("mute", "silence") or got.get("bad") in ("loud", "quiet")
        turned = got.get("bad") or got.get("to") or text.casefold().startswith("turn ")
        plainly = plainly or "hear" in text or words.startswith("foot") or (of == "steps" and turned)
        if not (ear or plainly or of == "music"):
            continue
        change = {"type": "set_sound", "of": of}
        if got.get("to"):
            return {**change, "volume": min(LOUDEST, int(got["to"]) / 100)}
        verb, bad = got.get("verb"), got.get("bad")
        if verb in ("mute", "silence") or got.get("how") == "silent":
            return {**change, "volume": 0}
        if got.get("how"):
            by = _EAR[got["how"]]
        elif bad:
            by = 0.6 if bad in ("loud", "high") else 1.5
        elif verb:
            by = 0.7 if verb in ("turn down", "down", "lower", "reduce", "decrease") else 1.35
        else:
            by = 1.6
        much = got.get("much")
        if much in ("a little", "a bit", "slightly"):
            by = 0.85 if by < 1 else 1.15
        elif much and much != "even":
            by = by * by
        return {**change, "by": round(by, 3)}
    return None


def said(change: dict[str, Any]) -> str:
    """What the studio answers, with how loud it is now."""
    of, volume, pitch, takes = change["of"], change.get("volume"), change.get("pitch"), change.get("takes")
    name = "all sounds" if of == "everything" else f"the {_NAME[of]}"
    if change.get("on"):
        return f"turned {'the sounds of nature' if of == 'nature' else name} on"
    if change.get("set"):
        return f"chose the {_SET_NAMES.get(change['set'], change['set'])} sounds for {_NAME[of]}"
    if takes is not None:
        return f"gave {name} a recording of your own" if takes else f"put back {name} as they came"
    if volume is not None:
        return f"set {name} to {round(volume * 100)}%" if volume else f"turned {name} off"
    return f"made {name} {'higher' if (pitch or 1) > 1 else 'deeper' if (pitch or 1) < 1 else 'as high as before'}"
