"""What a spell does and to whom, read from a sentence and told again in plain words (#430).

A kind has effects of its own: ice slows, fire burns on. Whoever asks for more, such as "that heals me 30", gets the
kind's own effects as a list with that added, and can change every one of them in Spells.
"""

from __future__ import annotations

import re
from typing import Any, NamedTuple

from app.services.spell_calls import read_call, read_jump
from app.services.spell_helpers import called
from app.services.spells import MOST_EFFECTS, Effect

# The same numbers as in `engine/fight.ts`: how much of a hit burns on each second, and how long things last.
BURN, BURNS, FROZEN, STUNNED, KNOCK, SLEEPS = 0.08, 4.0, 2.8, 1.6, 1.8, 6.0
# What each kind does by itself, so a sentence that only says so adds nothing.
_OWN = {"ice": ("slow", "freeze"), "fire": ("burn",), "lightning": ("stop",), "stone": ("push",),
        "dark": ("blind",), "mist": ("blind",),
        "ghost": ()}


def _own(part: dict[str, Any]) -> tuple[str, ...]:
    """What a part does by itself. A model does what it's made of."""
    return _OWN.get(part["thing"]["shown"], ("push",)) if part["element"] == "thing" else _OWN[part["element"]]


_THEM = (r"(?:him|her|it|them|(?:the |an |all |every |each |any )*"
         r"(?:enem(?:y|ies)|targets?|golems?|foes?|monsters?)(?:\s+inside)?)")
_WHOM = (r"(?P<whom>me|my\s+health|myself|you|us|the\s+player|(?:my\s+|all\s+|the\s+)*(?:allies|friends|team|people)"
         rf"|every(?:one|body)|{_THEM})")
_MUCH = (r"(?:\s+(?:for|by|with|of|up\s+to|against|from|to|at))?\s+(?P<much>\d{1,5}(?:\.\d+)?)"
         r"(?!\s*(?:seconds?|secs?|s\b|times|shards?|balls?|\w*balls?|bolts?|m\b|met))(?:\s*(?:%|percent|health|hp|"
         r"points?|life|damage|m/s))*(?P<each>\s+each\b(?!\s+second))?")
_LASTS = r"\s+(?:for|during)\s+(?P<lasts>\d{1,3}(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b"
_TAIL = rf"(?:{_MUCH})?(?:{_LASTS})?(?:\s+(?:a|per|each|every)\s+second\b)?"
_SAID = [(what, re.compile(rf"\b(?:{said}){_TAIL}(?![\w'])", re.I)) for what, said in (
    ("heal", rf"heal(?:s|ing)?(?:\s+{_WHOM})?"),
    ("shield", rf"(?:gives?|puts?|raises?)\s+(?:an?\s+)?{_WHOM}\s+an?\s+shield|shield(?:s|ing)?(?:\s+"
               rf"{_WHOM.replace('<whom>', '<whom2>')})?|protect(?:s|ing)?\s+{_WHOM.replace('<whom>', '<whom3>')}"),
    ("push", rf"(?:push|knock|blow|fling)(?:e?s|ing)?\s+{_THEM}(?:\s+(?:back(?:wards)?|away|over|down))?"
             rf"|(?:push|knock|blow)(?:e?s|ing)?\s+(?:back|away)\s+{_THEM}|knock\s?back|pushing"),
    ("pull", rf"(?:pull|drag|draw|suck|yank)(?:s|ing)?\s+{_THEM}"
             r"(?:\s+(?:closer|in|near(?:er)?|towards?\s+(?:me|you|us)|to\s+(?:me|you|us)))*"),
    ("sleep", rf"(?:puts?|sends?|lulls?|putting)\s+{_THEM}\s+(?:in)?to\s+sleep"
              rf"|(?:makes?|lets?)\s+{_THEM}\s+(?:fall\s+a)?sleep"),
    ("slow", rf"slow(?:s|ing)(?:\s+down)?(?:\s+{_THEM})?(?:\s+down)?|slow\s+(?:down\s+)?{_THEM}(?:\s+down)?"),
    ("freeze", rf"freez(?:es?|ing)\s+{_THEM}"),
    ("stop", rf"(?:stun|paraly[sz]|immobili[sz])(?:n?e?s|n?ing|e)?\s+{_THEM}|(?:hold|stop)s?\s+{_THEM}"
             r"(?:\s+(?:still|in\s+place|from\s+moving))"),
    ("blind", rf"blind(?:s|ing)?\s+{_THEM}"),
    ("burn", rf"burn(?:s|ing)?\s+{_THEM}|sets?\s+{_THEM}\s+on\s+fire"),
)]
_USUAL = {"heal": Effect(what="heal", whom="you", much=20),
          "shield": Effect(what="shield", whom="you", much=40, lasts=8),
          "push": Effect(what="push", much=8), "pull": Effect(what="pull", much=14),
          "sleep": Effect(what="sleep", much=0, lasts=SLEEPS), "slow": Effect(what="slow", much=0.5),
          "freeze": Effect(what="freeze", much=0, lasts=FROZEN), "stop": Effect(what="stop", much=0, lasts=STUNNED),
          "blind": Effect(what="blind", much=0, lasts=4), "burn": Effect(what="burn", much=5, lasts=BURNS)}


class Said(NamedTuple):
    """An effect as somebody asked for it."""

    effect: Effect
    # Whether they gave a number, and whether it's for each shard rather than for all of them.
    exact: bool
    each: bool
    # Whether it calls somebody without saying who.
    open: bool = False


def usual_effects(part: dict[str, Any]) -> list[dict[str, Any]]:
    """What a kind does by itself, as effects. `usualEffects` in `lib/spellParts.ts` does the same."""
    element = part["element"]
    if element == "thing":
        # One of ice slows and one of fire burns, and what is heavy makes whoever it hits stagger back.
        element = {"itself": "stone"}.get(part["thing"]["shown"], part["thing"]["shown"])
    if element in ("dark", "mist"):
        return [{"what": "blind", "whom": "enemies", "much": 0.0, "lasts": 0.0}] if part["field"]["blinds"] else []
    hits = [Effect(what="damage", much=part["damage"])]
    if element == "ice":
        hits.append(_USUAL["slow"])
    elif element == "fire":
        hits.append(Effect(what="burn", much=round(part["damage"] * BURN, 2), lasts=BURNS))
    elif element == "lightning":
        hits.append(_USUAL["stop"])
    elif element == "stone":
        hits.append(Effect(what="push", much=KNOCK))
    return [effect.model_dump() for effect in hits]


def read_effects(text: str) -> tuple[list[Said], str]:
    """The effects that a sentence asks for, and the sentence without them."""
    found: list[Said] = []
    one, text = read_call(text)
    if one:
        found.append(Said(one.effect, True, True, one.open))
    jump, text = read_jump(text)
    if jump:
        found.append(Said(jump, True, True))
    for what, said in _SAID:
        while match := said.search(text):
            parts = match.groupdict()
            much, lasts = parts["much"], parts["lasts"]
            values: dict[str, Any] = {"whom": _whom(parts, _USUAL[what].whom)}
            if much and what in ("heal", "shield", "push", "pull", "burn"):
                values["much"] = float(much)
            elif much and what == "slow":
                values["much"] = min(1.0, float(much) / 100 if float(much) > 1 else float(much))
            if lasts and _USUAL[what].lasts:
                values["lasts"] = min(120.0, float(lasts))
            if what == "shield" and values["whom"] == "enemies":
                values["whom"] = "you"
            found.append(Said(_USUAL[what].model_copy(update=values), bool(much or lasts), bool(parts["each"])))
            text = f"{text[:match.start()]} {text[match.end():]}"
    return found, re.sub(r"\s+", " ", text).strip()


def _whom(parts: dict[str, str | None], usual: str) -> str:
    said = next((parts[name] for name in ("whom", "whom2", "whom3") if parts.get(name)), None)
    if not said:
        return usual
    if re.fullmatch(r"me|my\s+health|myself|you|us|the\s+player", said, re.I):
        return "you"
    if re.fullmatch(r"every(?:one|body)", said, re.I):
        return "everyone"
    return "allies" if re.search(r"allies|friends|team|people", said, re.I) else "enemies"


def give(part: dict[str, Any], wanted: list[Said]) -> list[dict[str, Any]]:
    """What a finished part does once it also does what somebody asks for. Nothing when that is what it does anyway."""
    does, usual = part.get("does") or usual_effects(part), usual_effects(part)
    for effect, exact, each, _ in wanted:
        if not exact and effect.what in _own(part) and not part.get("does"):
            continue
        # What is healed or pushed adds up over everything that lands, and the sentence means all of it.
        if effect.what in ("heal", "push", "pull") and not each and part["count"] > 1:
            effect = effect.model_copy(update={"much": round(effect.much / part["count"], 2)})
        does = [old for old in does if (old["what"], old["whom"]) != (effect.what, effect.whom)] + [effect.complete()]
    return [] if does == usual else does[:MOST_EFFECTS]


def hits_for(part: dict[str, Any]) -> float:
    """What each shard, ball or bolt takes from an enemy."""
    if not (does := part.get("does")):
        return part["damage"]
    return sum(effect["much"] for effect in does if effect["what"] == "damage" and effect["whom"] != "you")


# How a helper fights, where it doesn't run up to an enemy.
FIGHTS = {"close": "", "arrows": " and shoots arrows", "stone": " and throws rocks"} | {
    element: f" and casts {element}" for element in ("ice", "fire", "lightning")}
_WHOM_TOLD = {"enemies": "enemies", "allies": "your allies", "you": "you", "everyone": "everyone"}


def effects_told(part: dict[str, Any]) -> str:
    """What a part does besides what its kind does by itself, as one sentence."""
    if not (does := part.get("does")):
        return ""
    count, usual, said = part["count"], usual_effects(part), []
    for effect in does:
        if effect in usual or effect["what"] == "damage" and effect["whom"] != "you":
            continue
        whom, much, lasts = _WHOM_TOLD[effect["whom"]], effect["much"], effect["lasts"]
        while_ = f" for {lasts:g} second{'' if lasts == 1 else 's'}" if lasts else ""
        if effect["what"] == "summon":
            helper, many = effect["helper"], effect["helper"]["count"] > 1
            said.append(f"calls {called(helper)} to your side{while_} ({'each ' if many else ''}with {much:g} health, "
                        f"{helper['strength']:g} a blow){FIGHTS[helper['fights']]}")
            continue
        if effect["what"] == "jump":
            said.append(f"takes you there, {much:g} meters at most")
            continue
        said.append({
            "heal": f"heals {whom} {round(much * count):g}", "shield": f"shields {whom} against {much:g}{while_}",
            "push": f"pushes {whom} away", "pull": f"pulls {whom} closer",
            "sleep": f"puts {whom} to sleep{while_}", "slow": f"slows {whom} by {round(much * 100)}%",
            "freeze": f"freezes {whom}{while_}", "stop": f"holds {whom} still{while_}",
            "blind": f"blinds {whom}{while_}", "burn": f"burns {whom}{while_}",
            "damage": f"takes {much * count:g} of your own health",
        }[effect["what"]])
    if not said:
        return ""
    listed = said[0] if len(said) == 1 else ", ".join(said[:-1]) + " and " + said[-1]
    waits = " Allies are people you have at your side: say \"make Mara my ally\", or set it under Life." if any(
        effect["whom"] == "allies" for effect in does) else ""
    if part.get("field"):
        return f"Every second it {listed}, for whoever stands inside.{waits}"
    return f"It also {listed}.{waits}"
