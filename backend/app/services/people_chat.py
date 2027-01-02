"""People in the chat: "Add a guard by the door who walks to the plaza", "Send Mara to the lake and back".

Simple sentences are read here without the local AI. The AI may answer with the same two directions,
`add_person` and `direct_person`, for the sentences that are not simple. Either way `carry_out` finds
the places and the people that the words mean, and turns them into ordinary edits.
"""

from __future__ import annotations

import math
import random
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

from app.engines import people
from app.schemas import EnvironmentBlueprint
from app.services import creature_words
from app.services.describe import COLORS, Looks, read_looks, wear
from app.services.designs import Recipe
from app.services.foliage import ground
from app.services.scene_edits import AddPerson, DirectPerson, Ends, SceneEditBatch, SceneEditError

Object = dict[str, Any]


Direction = AddPerson | DirectPerson


class CannotDirect(SceneEditError):
    """A direction that was understood but can't be followed in this world. The words are for the person who asked."""


@dataclass(frozen=True)
class Directed:
    """The edits a direction comes to, and the sentence that says what happens now."""

    batch: SceneEditBatch
    reply: str
    # What several designs can be made from, when it's one new person.
    recipe: Recipe | None = None
    # Who the designs are of, and what of it can't be made yet.
    about: str = ""


# --- Who ---------------------------------------------------------------------------------------------

_KINDS: dict[str, tuple[people.Age | None, people.Body | None]] = {
    "person": (None, None),
    "people": (None, None),
    "villager": (None, None),
    "local": (None, None),
    "someone": (None, None),
    "somebody": (None, None),
    "character": (None, None),
    "npc": (None, None),
    "man": ("adult", "man"),
    "men": ("adult", "man"),
    "guy": ("adult", "man"),
    "woman": ("adult", "woman"),
    "women": ("adult", "woman"),
    "lady": ("adult", "woman"),
    "boy": ("child", "man"),
    "girl": ("child", "woman"),
    "child": ("child", None),
    "children": ("child", None),
    "kid": ("child", None),
    "teenager": (None, None),
    "teen": (None, None),
    "gentleman": ("adult", "man"),
    "adult": ("adult", None),
    "elder": ("elder", None),
    "grandfather": ("elder", "man"),
    "grandpa": ("elder", "man"),
    "grandmother": ("elder", "woman"),
    "grandma": ("elder", "woman"),
}
# What people are known by, and what they look like for it. Words about somebody win over these.
_ROLES = {
    "guard": "navy jacket, navy cap, black trousers, black boots",
    "police officer": "navy shirt, navy cap, black trousers, black boots",
    "soldier": "athletic, green jacket, green cap, green trousers, black boots",
    "farmer": "straw hat, blue dungarees, boots",
    "gardener": "green shirt, straw hat, boots",
    "fisherman": "weathered face, blue jacket, beanie, boots",
    "sailor": "navy jumper, beanie",
    "hiker": "orange jacket, backpack, boots",
    "explorer": "brown jacket, backpack, boots",
    "traveller": "brown jacket, backpack, boots",
    "traveler": "brown jacket, backpack, boots",
    "tourist": "yellow t-shirt, straw hat, backpack",
    "worker": "orange jacket, yellow cap, boots",
    "builder": "orange jacket, yellow cap, boots",
    "mechanic": "blue dungarees, dirty face, boots",
    "miner": "brown dungarees, dirty face, boots",
    "blacksmith": "muscular, brown dungarees, dirty face, boots",
    "lumberjack": "burly, beard, red work shirt, beanie, boots",
    "carpenter": "beige work shirt, brown trousers, boots",
    "mail carrier": "blue jacket, blue cap, backpack",
    "postman": "blue jacket, blue cap, backpack",
    "doctor": "white shirt, glasses",
    "scientist": "white shirt, glasses",
    "professor": "brown suit, round glasses",
    "nurse": "teal shirt",
    "baker": "white shirt, white cap",
    "chef": "white shirt, white cap",
    "cook": "white shirt, white cap",
    "shopkeeper": "green shirt",
    "teacher": "brown jacket",
    "librarian": "green jumper, glasses",
    "student": "blue jacket, backpack",
    "artist": "purple shirt, scarf",
    "painter": "white shirt, scarf",
    "musician": "black shirt, black felt hat",
    "mayor": "black suit, scarf",
    "merchant": "red robe",
    "hunter": "green jacket, brown boots, cap",
    "detective": "brown suit, brown felt hat",
    "gangster": "black suit, black felt hat",
    "businessman": "navy suit",
    "businesswoman": "navy skirt suit",
    "lawyer": "charcoal suit",
    "secret agent": "black suit, sunglasses",
    "bodyguard": "muscular, black suit, sunglasses",
    "butler": "black suit with a bow tie",
    "groom": "black suit with a bow tie",
    "waiter": "white shirt, black trousers",
    "waitress": "white shirt, black skirt",
    "wizard": "very old, blue robe, long white beard, long hair",
    "witch": "black robe, long black hair, hooked nose",
    "sorceress": "purple robe, long hair",
    "monk": "bald, brown robe",
    "priest": "black robe",
    "elf": "slim, pointed ears, long blond hair, high cheekbones, green tunic",
    "dwarf": "1.35 m, burly, red beard, big nose, brown tunic, boots",
    "orc": "very muscular, bald, green skin, wide nose, underbite, heavy brow, pointed ears, brown tunic",
    "goblin": "1.2 m, very thin, bald, green skin, big hooked nose, big ears, pointed ears, brown tunic",
    "zombie": "gaunt, pale grey skin, dirty face, bags under the eyes",
    "vampire": "pale skin, slicked back black hair, high cheekbones, black suit",
    "pirate": "weathered face, stubble, long dark hair, white shirt, brown trousers, boots, scarf, an eye patch",
    "captain": "navy jacket, navy cap, white beard",
    "sheriff": "brown jacket, brown felt hat, boots",
    "cowboy": "brown jacket, brown felt hat, blue trousers, boots, a cowboy hat",
    "knight": "athletic, grey tunic, boots, armour",
    "warrior": "muscular, brown tunic, boots, a sword",
    "viking": "burly, long hair, blond beard, brown tunic, boots, an axe",
    "samurai": "athletic, black hair in a bun, dark red robe, a sword",
    "ninja": "slim, black jumper, black trousers, a mask",
    "archer": "slim, green tunic, boots, a bow",
    "king": "red robe, beard, a crown",
    "queen": "purple long dress, high cheekbones, a crown",
    "prince": "blue tunic, boots",
    "princess": "pink long dress, long blond hair",
    "firefighter": "athletic, red jacket, black trousers, boots, a helmet",
    "astronaut": "white jumper, white trousers, boots, a space suit",
    "pilot": "brown jacket, sunglasses, cap",
    "athlete": "athletic, white t-shirt, shorts, trainers",
    "boxer": "muscular, bald, shorts, crooked nose",
    "bride": "white long dress, hair in a bun, a veil",
    "granny": "very old, white hair in a bun, glasses, purple dress",
    "grandpa": "very old, bald, white moustache, glasses, brown jumper",
    "alien": "slim, bald, blue skin, very big eyes, small nose, small mouth, white tunic",
}
_PLURAL = {
    "policemen": "police officer",
    "policeman": "police officer",
    "policewoman": "police officer",
    "fishermen": "fisherman",
    "fisherwoman": "fisherman",
    "fisher": "fisherman",
    "postmen": "postman",
    "elves": "elf",
    "dwarves": "dwarf",
    "witches": "witch",
    "businessmen": "businessman",
    "businesswomen": "businesswoman",
}
# Who somebody with this work is, when the word itself says it.
_BODIES: dict[str, people.Body] = {
    "fisherman": "man",
    "policeman": "man",
    "policewoman": "woman",
    "fisherwoman": "woman",
    "postman": "man",
    "businessman": "man",
    "businesswoman": "woman",
    "waitress": "woman",
    "waiter": "man",
    "witch": "woman",
    "sorceress": "woman",
    "wizard": "man",
    "monk": "man",
    "priest": "man",
    "groom": "man",
    "butler": "man",
    "lumberjack": "man",
    "blacksmith": "man",
    "king": "man",
    "queen": "woman",
    "prince": "man",
    "princess": "woman",
    "bride": "woman",
    "cowboy": "man",
    "viking": "man",
    "knight": "man",
    "granny": "woman",
    "grandpa": "man",
    "dwarf": "man",
    "orc": "man",
}
# What people ask for as a character that isn't a person, and that the studio has no body for.
_NO_BODY = (
    "robot|android|cyborg|dragon|monster|beast|giant|troll|ogre|skeleton|ghost|demon|angel|mermaid|centaur|minotaur"
    "|unicorn|dinosaur|animal|dog|cat|horse|cow|pig|sheep|goat|wolf|bear|lion|tiger|fox|rabbit|bird|chicken|duck|fish"
    "|snake|spider|baby"
)
_COUNTS = {
    "a": 1,
    "an": 1,
    "one": 1,
    "two": 2,
    "a couple of": 2,
    "three": 3,
    "a few": 3,
    "some": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}
_NOUNS = sorted([*_KINDS, *_ROLES, *_PLURAL, *(f"{noun}s" for noun in (*_KINDS, *_ROLES))], key=len, reverse=True)
_NOUN = "|".join(re.escape(noun) for noun in _NOUNS)


def _body_of(words: str) -> people.Body | None:
    """Whether the words say that somebody is a man or a woman: "his", "a beard", "a businesswoman"."""
    said = words.casefold()
    for noun, body in _BODIES.items():
        if re.search(rf"\b{noun}\b", said):
            return body
    if re.search(r"\b(?:she|her|hers|female|lady|woman|girl|lipstick|dress|skirt|gown)\b", said):
        return "woman"
    return (
        "man"
        if re.search(r"\b(?:he|his|him|male|man|boy|\w*beard(?:ed)?|mou?stache|stubble|goatee|sideburns)\b", said)
        else None
    )


def _without_nouns(words: str) -> str:
    """A description without the word for who it is about, which the rest of this file knows already."""
    words = re.sub(
        # "A black blacksmith" too, but a white wizard wears white.
        rf"\b(black|brown|white) (?=(?:{_NOUN})\b)(?!wizard|witch|knight|elf|ninja|king|queen)",
        r"\1 skin, ",
        words,
        flags=re.I,
    )
    return re.sub(rf"(?<![\w-])(?:{_NOUN}|npc|character|hero(?:ine)?)(?![\w'-])", " ", words, flags=re.I)


# --- Clothes -----------------------------------------------------------------------------------------

_COLOR = "|".join([*COLORS, "blond", "blonde", "ginger", "dark"])
_CLOTHES = (
    "jacket", "coat", "long coat", "raincoat", "suit", "shirt", "blouse", "t-shirt", "tshirt", "tee", "jumper",
    "sweater",
    "dress", "skirt", "robe", "dungarees", "hat", "cap", "straw hat", "beanie", "woolly hat", "backpack", "rucksack",
    "scarf", "glasses", "sunglasses", "boots", "shoes", "trousers", "pants", "jeans", "shorts", "hair", "beard",
    "moustache", "mustache",
)  # fmt: skip
_ITEM = re.compile(
    rf"(?:\b(?P<color>{_COLOR})\s+)?\b(?P<item>{'|'.join(sorted(map(re.escape, _CLOTHES), key=len, reverse=True))})\b",
    re.I,
)


def dress(look: people.Person, words: str) -> people.Person:
    """The same person in the clothes that the words name."""
    wish = read_looks(words)
    if not wish and (plain := re.search(rf"\b({'|'.join(COLORS)})\b", words, re.I)):
        wish.change["jacket"] = COLORS[plain[1].casefold()]
    if not wish:
        raise CannotDirect(_unknown(wish, words))
    return wear(look, 1.7, wish, str(look.face))[0]


def _unknown(wish: Looks, words: str) -> str:
    """What to say when nothing in a description can be made."""
    if wish.missing:
        return f"I can't make {_listed(wish.missing)} yet, so nothing changed."
    return (
        f'I don\'t know what "{words.strip()}" looks like yet. Try a body, a face, hair or clothes, '
        'like "taller", "a bigger nose", "long red hair" or "a green jacket".'
    )


def _not_made(wish: Looks) -> str:
    """An honest line about what was left out, or nothing."""
    parts = []
    if wish.missing:
        parts.append(
            f"I can't make {_listed(wish.missing)} yet, so I left {'that' if len(wish.missing) == 1 else 'those'} out."
        )
    if wish.left:
        parts.append(f'I didn\'t understand "{wish.left}".')
    return " " + " ".join(parts) if parts else ""


# --- Reading a sentence -------------------------------------------------------------------------------

_NEAR = r"(?:by|near|beside|next to|close to|in front of|outside|at|on|in|around|behind|under)"
_WALK = (
    r"(?:walk(?:s|ing)?|go(?:es|ing)?|run(?:s|ning)?|head(?:s|ing)?|move(?:s|ing)?|travel(?:s|ling)?"
    r"|hik(?:e|es|ing)|jog(?:s|ging)?)"
)
_ROAM = r"(?:stroll(?:s|ing)?|wander(?:s|ing)?|roam(?:s|ing)?|explor(?:e|es|ing)|play(?:s|ing)?)"
_PATROL = r"(?:patrol(?:s|ling)?|pac(?:e|es|ing)|" + _WALK[3:]


def squeezed(words: str) -> str:
    """The words with single spaces between them. The patterns here count on it, and stay fast however long the gaps."""
    return " ".join(words.split())


def _places(words: str) -> list[str]:
    parts = re.split(r" ?,? ?(?:\band then\b|\bthen\b|\band\b|,|\bvia\b) ?", words)
    return [re.sub(r"^(?:to|over to|past|on to|onto|towards?)\s+", "", part).strip() for part in parts if part.strip()]


def read_action(words: str) -> dict[str, Any] | None:
    """What somebody is asked to do, or None when the words say something else."""
    text = squeezed(words)
    if not text:
        return {}
    ends: Ends = "stop"
    again = re.search(
        r" ?,? ?(?:(?:and|then) ){0,2}(?:(?:walks?|goes|go|comes?|runs?) )?"
        r"(?:(?:straight )?back(?: (?:again|home))?|home)$",
        text,
    )
    loop = re.search(
        r" ?,? ?(?:and )?(?:in a (?:loop|circle)|round and round|again and again|over and over|forever|all day)$",
        text,
    )
    stay = re.search(r" ?,? ?(?:and )?(?:stays?|stops?|waits?|stands?)(?: there)?$", text)
    if again and re.match(_PATROL, text):
        ends, text = "back", text[: again.start()]
    elif loop and re.match(rf"{_PATROL}|{_ROAM}", text):
        ends, text = "round", text[: loop.start()]
    elif stay and stay.start() and re.match(_PATROL, text):
        text = text[: stay.start()]
    if match := re.fullmatch(rf"{_PATROL}\s+(?:back and forth\s+)?between\s+(.+?)\s+and\s+(.+)", text):
        return {"doing": "walk", "visit": [match[1], match[2]], "ends": "back"}
    if match := re.fullmatch(rf"{_WALK}\s+from\s+(.+?)\s+to\s+(.+)", text):
        return {"doing": "walk", "near": match[1], "visit": _places(match[2]), "ends": ends}
    if re.fullmatch(
        rf"(?:{_ROAM}|patrol(?:s|ling)?|{_WALK}\s+(?:around|about))"
        r"(?:\s+(?:around|about|the|in|through|a|village|town|city|streets?|here|bit|area|freely|and))*",
        text,
    ):
        return {"doing": "stroll"}
    if match := re.fullmatch(rf"{_PATROL}\s+((?:over\s+)?(?:to|past|towards?)\s+.+)", text):
        return {"doing": "walk", "visit": _places(match[1]), "ends": ends}
    if match := re.fullmatch(rf"(?:{_ROAM}|{_PATROL})\s+(?:around|about|along|by|near)\s+(.+)", text):
        return {"doing": "stroll", "near": match[1]}
    if re.fullmatch(rf"{_WALK}", text):
        return {"doing": "stroll"}
    for doing, verb in (
        ("sit", r"(?:sit(?:s|ting)?|rest(?:s|ing)?)(?:\s+down)?"),
        ("wave", r"wav(?:e|es|ing)"),
        ("talk", r"(?:talk(?:s|ing)?|chat(?:s|ting)?|speak(?:s|ing)?)"),
        (
            "stand",
            r"(?:stand(?:s|ing)?(?:\s+(?:still|there|up))?"
            r"|stop(?:s|ping)?(?:\s+(?:there|walking|moving|talking|waving))?"
            r"|wait(?:s|ing)?|stay(?:s|ing)?(?:\s+there)?|keep(?:s|ing)? watch)",
        ),
    ):
        if match := re.fullmatch(
            rf"{verb}(?:\s+(?:hello|goodbye|here|there|for me|right here))?"
            r"(?:\s+(?:to|at|with)\s+(?:me|us|you|everyone|people|the player|each other|one another))?",
            text,
        ):
            return {"doing": doing}
        if match := re.fullmatch(rf"{verb}\s+(?P<place>{_NEAR}\s+.+)", text):
            return {"doing": doing, "near": _place_words(match["place"])}
        if doing == "talk" and (match := re.fullmatch(rf"{verb}\s+(?:to|with)\s+(?P<whom>.+)", text)):
            return {"doing": "talk", "near": match["whom"]}
    return None


def _place_words(words: str) -> str:
    return re.sub(rf"^{_NEAR}\s+", "", words.strip())


def _clean(message: str) -> str:
    text = re.sub(r"\s+", " ", message.strip().strip(".!").replace("’", "'"))
    # "Add a guard. He walks to the plaza." is one request in two sentences.
    text = re.sub(
        r"[.,]?\s+(?:and\s+)?(?:he|she|they)\s+(?:should\s+|must\s+)?(?=\w+\b)", " who ", text, count=1, flags=re.I
    )
    text = re.sub(r"\ba\s+(?:crowd|group|bunch)\s+of\s+(?=\d|\w+\s+people)", "", text, flags=re.I)
    text = re.sub(r"\ba\s+(?:crowd|group|bunch)\s+of\s+", "five ", text, flags=re.I)
    return re.sub(
        r"^(?:please|now|and|then|ok|okay|can you|could you|i want you to|i want|i'd like)\s+", "", text, flags=re.I
    )


_COUNTED = "|".join(sorted(_COUNTS, key=len, reverse=True))
_WORN = "|".join(sorted(map(re.escape, _CLOTHES), key=len, reverse=True))
_ADD = re.compile(
    rf"^(?:add|place|put|create|make|bring|spawn|have)\s+(?:(?P<count>{_COUNTED}|\d+)\s+)?"
    r"(?P<adjectives>(?:(?:more|new|young|old|elderly|tall|friendly|local|little|small|other|another"
    rf"|{_COLOR})\s+)*)(?P<who>{_NOUN})\b(?P<rest>.*)$",
    re.I,
)
_NAMED = re.compile(
    r"\s*,?\s*\b(?:named|called|by the name of|whose name is)\s+(?P<name>[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?|[a-z][\w'-]*)"
)
_WEARING = re.compile(
    rf"\s*,?\s*\b(?:who\s+(?:is|are)\s+)?(?:(?:who\s+)?(?:wearing|wears?|dressed in|has|have)|with|in)\s+"
    rf"(?P<clothes>(?:(?:and|a|an|the|,|{_COLOR}|{_WORN})(?:\s+|(?=,)|$))+)",
    re.I,
)
_WHO_DOES = re.compile(
    r"\s*,?\s*\b(?:who(?:'s| is| are)?|that(?:'s| is| are)?|and (?:have|make|let) (?:them|him|her)|,?\s*and)\s+"
    r"(?P<action>.+)$",
    re.I,
)
_VERB = (
    rf"(?:{_WALK}|{_ROAM}|patrol|pac(?:e|ing)|sit|rest|wav(?:e|ing)|talk|chat|speak"
    r"|stand|stop|wait|stay|keep(?:ing)? watch)"
)


def _wearing(text: str) -> tuple[str, str | None]:
    match = _WEARING.search(text)
    if not match or not (_ITEM.search(match["clothes"]) or re.search(rf"\b(?:{_COLOR})\b", match["clothes"], re.I)):
        return text, None
    clothes = re.sub(r"(?:\s|,|\band\b)+$", "", match[0].strip(" ,"))
    left = text[: match.start()] + " " + text[match.end() :]
    # The "and" of "in a red coat and walks" goes on to what they do.
    if re.search(r"\band\s*$", match["clothes"]):
        left = text[: match.start()] + " and " + text[match.end() :]
    return left, clothes


def _read_add(text: str) -> AddPerson | None:
    match = _ADD.match(text)
    if not match:
        return None
    said, rest = (match["count"] or "a").casefold(), match["rest"]
    count = int(said) if said.isdigit() else _COUNTS[said]
    who = match["who"].casefold()
    who = _PLURAL.get(who) or (who if who in _KINDS or who in _ROLES else who.removesuffix("s"))
    adjectives = match["adjectives"].casefold().split()
    if match["count"] is None and match["who"].casefold() != who:
        count = 3
    if {"old", "elderly"} & set(adjectives):
        who = f"old {who}"
    values: dict[str, Any] = {"who": who, "count": count}
    if named := _NAMED.search(rest):
        values["name"] = named["name"][0].upper() + named["name"][1:]
        rest = rest[: named.start()] + rest[named.end() :]
    rest, clothes = _wearing(rest)
    colors = [word for word in adjectives if word in COLORS]
    if clothes or colors:
        values["wearing"] = clothes or f"in {colors[0]}"
    kinds = [word for word in adjectives if word in ("young", "elderly", "tall", "little", "small")]
    if kinds:
        values["looks"] = f"{' '.join(kinds)} {who}"
    rest = re.sub(r"\s+", " ", rest).strip(" ,")
    action = ""
    if doing := _WHO_DOES.search(f" {rest}"):
        rest, action = f" {rest}"[: doing.start()].strip(" ,"), doing["action"]
    elif bare := re.search(rf"(?:^|\s)(?P<action>{_VERB}\w*\b.*)$", rest):
        rest, action = rest[: bare.start()].strip(" ,"), bare["action"]
    done = read_action(action.casefold())
    if done is None:
        return None
    if rest:
        if not re.match(rf"{_NEAR}\s+\w", rest, re.I):
            return None
        near = _place_words(rest)
        if re.fullmatch(
            r"(?:the\s+)?(?:scene|world|map|here|village|town|city|streets?)", near, re.I
        ) and near.casefold() not in ("here", "street", "the street"):
            near = ""
        if near:
            # "by the lake, sitting on a bench" has two places, and the bench wins.
            values["near"] = near
    values |= done
    return AddPerson(type="add_person", **values)


_MAKE = re.compile(
    r"^(?:add|place|put|create|make|bring|spawn|have|generate|design|imagine|invent|draw|build|give|show"
    r"|(?:i )?need|want)\s+"
    rf"(?:me\s+|us\s+)?(?:(?P<count>{_COUNTED}|\d+)\s+)?(?P<rest>.+)$",
    re.I,
)
# Words that say the sentence is about something else, when they stand before the person.
_ELSE = re.compile(
    r"\b(?:of|for|to|with|by|near|in|on|at|from|like|house|building|statue|tree|car|spell|sound|music|song|sign|world|map)\b",
    re.I,
)
# "Go", "goes" and "sitting", and not the start of "golden".
_DOES_IT = rf"{_VERB}(?:s|es|ing|[a-z]?ting|ping)?"
_SPLIT = re.compile(
    r"(\s*,\s*(?:and\s+)?|\s+and\s+|\s+(?=(?:with|wearing|who|that|dressed|carrying|holding|in|by|near|beside|next to"
    rf"|close to|in front of|outside|behind|at|on|under|around|{_DOES_IT})\b))",
    re.I,
)
_ON_BODY = re.compile(
    r"\b(scar\w*|soot|mud|dirt|freckles|hair|bags|braids?|tattoos?|paint) (on|over|in|across|under|above|through) "
    r"((?:his|her|their|the|a|an|one|two) (?:left |right )?\w+)",
    re.I,
)


def _pieces(words: str) -> tuple[str, str]:
    """Splits what follows a person into how they look, in the same words, and where they are and what they do."""
    words = _ON_BODY.sub(lambda m: f"{m[1]}~{m[2]}~{m[3].replace(' ', '~')}", words)
    parts, looks, does, busy = _SPLIT.split(words), [], [], False
    for at in range(0, len(parts), 2):
        joint, part = parts[at - 1] if at else " ", parts[at].replace("~", " ").strip()
        if not part:
            continue
        bare = re.sub(r"^(?:who|that|and|is|are|'s|he|she|they|stands? out)\s+", "", part, flags=re.I)
        bare = re.sub(r"^(?:is|are)\s+", "", bare, flags=re.I)
        verb = re.match(rf"{_DOES_IT}\b", bare, re.I)
        wish = read_looks(part)
        there = re.match(rf"{_NEAR}\s+\w", bare, re.I) and not (wish.missing and re.match(r"in\s", bare, re.I))
        if verb or (there and not (wish and not wish.left)) or (busy and not wish and not wish.missing):
            does.append(joint + part)
            busy = True
        else:
            looks.append(joint + part)
            busy = False
    return "".join(looks), re.sub(r"\s+", " ", "".join(does)).strip(" ,")


def _where(rest: str) -> dict[str, Any] | None:
    """What somebody new does and where, or None when the words say something else."""
    values: dict[str, Any] = {}
    rest = re.sub(r"\s+", " ", rest).strip(" ,")
    action = ""
    if re.match(rf"{_DOES_IT}\b", rest, re.I):
        rest, action = "", rest
    elif doing := _WHO_DOES.search(f" {rest}"):
        rest, action = f" {rest}"[: doing.start()].strip(" ,"), doing["action"]
    elif bare := re.search(rf"(?:^|\s)(?P<action>{_VERB}\w*\b.*)$", rest):
        rest, action = rest[: bare.start()].strip(" ,"), bare["action"]
    done = read_action(action.casefold())
    if done is None:
        return None
    if rest:
        if not re.match(rf"{_NEAR}\s+\w", rest, re.I):
            return None
        near = _place_words(rest)
        if re.fullmatch(
            r"(?:the\s+)?(?:scene|world|map|here|village|town|city|streets?)", near, re.I
        ) and near.casefold() not in ("here", "street", "the street"):
            near = ""
        if near:
            # "by the lake, sitting on a bench" has two places, and the bench wins.
            values["near"] = near
    return values | done


def _read_described(text: str, strict: bool) -> AddPerson | None:
    """Somebody new from any description. When `strict`, only one in which every word is known."""
    text = re.sub(r"[.;]\s+", ", ", text)
    match = _MAKE.match(text) or (None if strict else re.match(r"(?P<count>an?) (?P<rest>.+)$", text, re.I))
    if not match:
        return None
    # "A character: a tired detective" is about the detective.
    rest = re.sub(
        r"^(?:(?:new|different|playable|game) )*(?:character|person|npc)"
        r"(?:\s*[:,]\s*|\s+(?:who is|who's|that is|(?:who |that )?(?:looks|looking) like|like|of) )(?=an? )an? ",
        "",
        match["rest"],
        flags=re.I,
    )
    found = re.search(rf"(?<![\w-])(?P<who>{_NOUN})(?![\w-])", rest, re.I)
    if not found or _ELSE.search(re.sub(r"\bin (?:his|her|their) \w+(?: \w+)?", "", rest[: found.start()], flags=re.I)):
        return None
    if re.match(r"'s?\s+\w", rest[found.end() :]):
        return None
    before, after, noun = rest[: found.start()], rest[found.end() :], found["who"].casefold()
    said = (match["count"] or "a").casefold()
    if re.match(r"\d", said) and re.match(r"[- ]?(?:year|yr)", before.strip()):
        before, said = f"{said}{before}", "a"
    count = int(said) if said.isdigit() else _COUNTS[said]
    who = _PLURAL.get(noun) or (noun if noun in _KINDS or noun in _ROLES else noun.removesuffix("s"))
    if match["count"] is None and noun != who and noun not in _PLURAL:
        count = 3
    values: dict[str, Any] = {"who": who, "count": min(20, max(1, count))}
    if named := _NAMED.search(after):
        values["name"] = named["name"][0].upper() + named["name"][1:]
        after = after[: named.start()] + after[named.end() :]
    looks, does = _pieces(after)
    before = re.sub(r"\b(?:another|other|more|new|different|random|friendly|local|a|an|the)\b", " ", before, flags=re.I)
    # A word like "teenager" says something about them too, and the others are left out when it is read.
    described = re.sub(r"\s+([,.])", r"\1", " ".join(f"{before} {noun} {looks}".split())).strip(" ,")
    done = _where(does)
    if done is None:
        if strict:
            return None
        done, described = {}, f"{described} {does}"
    if strict and read_looks(_without_nouns(described)).left:
        return None
    if body := _body_of(described):
        values["body"] = body
    if described.casefold() not in (noun, who):
        values["looks"] = described[:600]
    return AddPerson(type="add_person", **(values | done))


_AGAIN = re.compile(
    r"(?:(?:make|create|generate|give|show|try|do|i want)\s+)?(?:me\s+)?(?:it\s+|(?:him|her|them)\s+)?"
    r"(?:into\s+)?(?:a |an )?(?:(?:different|another|new) (?:one|person|character|version|look)"
    r"|someone else|somebody else|again|once more)"
    r"(?:\s+(?:please|instead|again))?",
    re.I,
)


def _read_changed(text: str, known: Callable[[str], bool], chosen: bool, strict: bool) -> DirectPerson | None:
    """How somebody who is there already should look from now on."""
    if chosen and _AGAIN.fullmatch(text):
        return DirectPerson(type="direct_person", who="them", again=True)
    # "Mara's nose" is Mara and a nose, and "remove his beard" is him without one.
    text = re.sub(
        r"^(?:remove|take off|shave off|lose|take away|delete)\s+(his|her|their|the|[\w' ]+?'s)\s+(\w+)$",
        lambda m: f"no {m[2]}" if m[1].casefold() == "the" else f"make {m[1]} without {m[2]}",
        text,
        flags=re.I,
    )
    text = (
        re.sub(
            r"\b(his|her|their)\b(?=\s+\w)",
            lambda m: {"his": "him", "her": "her", "their": "them"}[m[1].casefold()],
            text,
            count=1,
            flags=re.I,
        )
        if re.match(r"(?:make|change|turn|give|set|dye|paint|let)\s+(?:his|her|their)\b", text, re.I)
        else text
    )
    text = re.sub(r"(\w)'s\b(?=\s)", r"\1", text, count=1)
    match = re.match(r"(?:(?:make|give|turn|change|let|have|set|dye|paint|dress|put|age)\s+)?(?P<rest>.+)$", text, re.I)
    if not match:
        return None
    words = match["rest"].split()
    for size in range(min(5, len(words) - 1), 0, -1):
        who, looks = " ".join(words[:size]).strip(" ,"), " ".join(words[size:])
        if not known(who):
            continue
        looks = re.sub(
            r"^(?:should (?:be|have|wear|look)|must (?:be|have)|needs?(?: to be)?|is|are|has|have|look(?:s)?|into|to|be"
            r"|wear|wears)\s+",
            "",
            looks,
            flags=re.I,
        )
        wish = read_looks(looks, worn=True)
        if (wish or wish.missing) and not (strict and wish.left):
            return DirectPerson(type="direct_person", who=who, looks=looks)
        return None
    # Nobody is named, but somebody is picked: "a bigger nose", "older", "make the coat green".
    looks = re.sub(r"^(?:the)\s+", "", match["rest"], flags=re.I)
    wish = read_looks(looks, worn=True)
    if chosen and wish and not wish.left:
        return DirectPerson(type="direct_person", who="them", looks=looks)
    return None


def not_a_person(message: str) -> str | None:
    """What to answer to "make a robot with a laser", which the studio has no body for."""
    text = _clean(message)
    made = _MAKE.match(text)
    found = made and re.search(rf"\b(?P<who>{_NO_BODY})s?\b", made["rest"], re.I)
    if not made or not found or re.match(r"(?:make|let|have)\s+(?:the|my|all|both)\b", text, re.I):
        return None
    before = made["rest"][: found.start()]
    if _ELSE.search(before) or re.search(rf"\b(?:{_NOUN})\b", before, re.I):
        return None
    if one := creature_words.any_kind(found["who"]):
        ask = f"add {'an' if one[0] in 'aeiou' else 'a'} {one} that attacks me"
        return f"I make animals and monsters as enemies so far. Say \"{ask}\" and pick a design."
    return f"I have no body for a {found['who'].casefold()} yet, so I can't make one. Nothing changed."


def _read_direct(text: str, known: Callable[[str], bool]) -> DirectPerson | None:
    """Reads a sentence about somebody who is there already. `known` says whether words name someone."""
    patterns: tuple[tuple[str, Callable[[re.Match[str]], dict[str, Any] | None]], ...] = (
        (
            r"(?:rename|call|name)\s+(?P<who>.+?)\s+(?:to\s+|as\s+)?(?P<name>[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?)",
            lambda m: {"name": m["name"]},
        ),
        (r"(?:change|set)\s+(?P<who>.+?)(?:'s)?\s+name\s+to\s+(?P<name>.+)", lambda m: {"name": m["name"].strip()}),
        (
            r"(?:give|dress|put)\s+(?P<who>.+?)\s+(?P<clothes>(?:a|an|in|some|on)\s+.+)",
            lambda m: (
                {"wearing": m["clothes"]}
                if _ITEM.search(m["clothes"]) or re.fullmatch(rf"in\s+(?:{_COLOR})", m["clothes"], re.I)
                else None
            ),
        ),
        (
            r"(?:make|have|let)\s+(?P<who>.+?)\s+wear\s+(?P<clothes>.+)",
            lambda m: {"wearing": m["clothes"]} if _ITEM.search(m["clothes"]) else None,
        ),
        (r"send\s+(?P<who>.+?)\s+(?P<to>(?:over\s+)?to\s+.+)", lambda m: read_action(f"walk {m['to']}".casefold())),
        (r"stop\s+(?P<who>.+?)", lambda m: {"doing": "stand"}),
        (
            r"(?:move|put|place|bring)\s+(?P<who>.+?)\s+(?:over\s+)?(?P<place>(?:to|" + _NEAR[3:] + r"\s+.+)",
            lambda m: {"near": _place_words(re.sub(r"^to\s+", "", m["place"]))},
        ),
        (
            r"(?:(?:tell|ask|make|have|let|get|order)\s+)?(?P<who>.+?)\s*,?\s+(?:to\s+|should\s+|must\s+|can\s+)?"
            rf"(?P<action>{_VERB}\w*\b.*)",
            lambda m: read_action(m["action"].casefold()),
        ),
    )
    for pattern, read in patterns:
        match = re.fullmatch(pattern, text, re.I)
        if not match or not known(match["who"]):
            continue
        values = read(match)
        if values:
            return DirectPerson(type="direct_person", who=match["who"], **values)
    return None


def read(message: str, project: Object, selected_id: str | None, strict: bool = True) -> Direction | None:
    """What a sentence asks of people, or None when it isn't about them.

    `strict` leaves sentences with unknown words to the local AI. Without it they are followed as far as they go."""
    text = _clean(message)
    if len(text) > 600:
        return None
    here = [obj for obj in _objects(project) if obj.get("kind") == "person"]
    chosen = any(obj["id"] == selected_id for obj in here)

    def known(who: str) -> bool:
        return bool(_who(who, here, selected_id))

    simple = not (len(text) > 300 or re.search(r"[;\n?]|[.!]\s", text))
    try:
        return (
            (_read_add(text) or _read_direct(text, known) if simple else None)
            or _read_described(text, strict)
            or (_read_changed(text, known, chosen, strict) if simple else None)
        )
    except ValueError:
        return None


# --- Finding people and places -------------------------------------------------------------------------


def _objects(project: Object) -> list[Object]:
    return list((project.get("preview") or {}).get("objects") or [])


def _bare(words: str) -> str:
    return re.sub(r"^(?:the|a|an|my|our|that|this|one of the|nearest|closest) ", "", squeezed(words).casefold())


def _who(words: str, here: list[Object], selected_id: str | None) -> list[Object]:
    """The people that some words stand for."""
    said = _bare(words)
    if said in (
        "everyone",
        "everybody",
        "all",
        "all of them",
        "all people",
        "all the people",
        "people",
        "all villagers",
        "villagers",
        "they all",
    ):
        return here
    by_id = [obj for obj in here if obj["id"] == words.strip()]
    if by_id:
        return by_id
    if said in (
        "him",
        "her",
        "them",
        "he",
        "she",
        "they",
        "it",
        "person",
        "selected person",
        "man",
        "woman",
        "character",
    ):
        chosen = [obj for obj in here if obj["id"] == selected_id]
        if chosen or said in ("him", "her", "them", "he", "she", "they", "it"):
            return chosen
    parts = re.split(r" ?(?:,|\band\b) ?(?:the )?", said)
    if len(parts) > 1:
        each = [_who(part, here, selected_id) for part in parts if part]
        return [obj for group in each for obj in group] if all(each) else []
    names = [obj for obj in here if str(obj.get("label", "")).casefold() == said]
    if names:
        return names[:1]
    roles = [
        obj
        for obj in here
        if str(obj.get("detail", "")).casefold() == said
        or re.fullmatch(rf"{re.escape(said)} \d+", str(obj.get("label", "")).casefold())
    ]
    if roles:
        return roles[:1]
    single = said.removesuffix("s")
    if single in _ROLES:
        return [obj for obj in here if str(obj.get("detail", "")).casefold() == single]
    first = [obj for obj in here if str(obj.get("label", "")).casefold().split(" ")[0] == said]
    return first if len(first) == 1 else []


@dataclass(frozen=True)
class Place:
    x: float
    z: float
    # The way somebody who stands there faces.
    turn: float
    words: str
    seat: bool = False


_BUILDINGS = {
    "house",
    "home",
    "cottage",
    "building",
    "door",
    "front door",
    "entrance",
    "shop",
    "tower",
    "cabin",
    "hut",
    "office",
    "residence",
    "block",
    "school",
    "inn",
    "gate",
    "farm",
    "barn",
    "church",
    "store",
    "apartment",
}
_THINGS = {
    "bench": ("bench",),
    "streetlight": ("streetlight",),
    "street light": ("streetlight",),
    "lamp": ("streetlight",),
    "lamp post": ("streetlight",),
    "car": ("vehicle",),
    "vehicle": ("vehicle",),
    "tree": ("tree",),
    "forest": ("tree",),
    "woods": ("tree",),
    "trees": ("tree",),
    "vending machine": ("vending_machine",),
    "neon sign": ("neon_sign",),
    "sign": ("neon_sign", "billboard"),
    "billboard": ("billboard",),
    "planter": ("planter",),
    "crate": ("crate",),
    "fence": ("fence",),
}
_WATER = {
    "lake",
    "water",
    "sea",
    "shore",
    "beach",
    "coast",
    "ocean",
    "pond",
    "waterfront",
    "harbor",
    "harbour",
    "lakeside",
    "seaside",
    "waterside",
}
_MIDDLE = {
    "plaza",
    "square",
    "town square",
    "village square",
    "village green",
    "green",
    "park",
    "center",
    "centre",
    "middle",
    "market",
    "village",
    "town",
    "city",
    "town center",
    "town centre",
    "village center",
    "village centre",
    "city center",
    "city centre",
    "middle of the village",
    "middle of the town",
    "center of the village",
    "center of town",
    "middle of town",
    "centre of the village",
    "main square",
}


class _World:
    """Looks up places by the words people use for them."""

    def __init__(self, project: Object, selected_id: str | None, looking_at: tuple[float, float] | None = None):
        self.preview = project["preview"]
        self.terrain = self.preview["terrain"]
        self.objects = _objects(project)
        self.people = [obj for obj in self.objects if obj.get("kind") == "person"]
        self.selected = next((obj for obj in self.objects if obj["id"] == selected_id), None)
        self.buildings = [obj for obj in self.objects if obj["kind"] == "building"]
        self.edge = self.terrain["size_m"] / 2 - 3
        self.solid = [
            obj
            for obj in self.objects
            if obj.get("kind") != "person"
            and not (obj["kind"] == "tree" and (obj.get("foliage") or {}).get("species") in ("grass", "moss", "shrub"))
        ]
        self.looking_at = looking_at
        self.taken: list[tuple[float, float]] = [(obj["position"][0], obj["position"][2]) for obj in self.people]

    def middle(self) -> tuple[float, float]:
        """Where people come together: among the benches, or else among the buildings."""
        benches = [obj for obj in self.objects if self._is(obj, ("bench",))]
        if len(benches) > 2:
            xs, zs = (sorted(obj["position"][axis] for obj in benches) for axis in (0, 2))
            return xs[len(xs) // 2], zs[len(zs) // 2]
        if not self.buildings:
            return 0.0, 0.0
        xs, zs = (sorted(obj["position"][axis] for obj in self.buildings) for axis in (0, 2))
        return xs[len(xs) // 2], zs[len(zs) // 2]

    def height(self, x: float, z: float) -> float:
        return float(ground(self.terrain, x, z)[0])

    def dry(self, x: float, z: float) -> bool:
        if max(abs(x), abs(z)) > self.edge:
            return False
        water = self.preview.get("water") or {}
        level = water["level_m"] if water.get("visible") else self.terrain.get("water_level_m", -math.inf)
        if self.height(x, z) < level + 0.15:
            return False
        return all(
            self._from_line(river, x, z)[0] > river["width_m"] / 2 + 0.6 for river in self.preview.get("rivers") or []
        )

    @staticmethod
    def _from_line(line: Object, x: float, z: float) -> tuple[float, float, float]:
        """How far a road or a river is, and its nearest point."""
        best = (math.inf, x, z)
        for (ax, _, az), (bx, _, bz) in pairwise(line["points"]):
            dx, dz = bx - ax, bz - az
            t = min(1.0, max(0.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1.0)))
            px, pz = ax + dx * t, az + dz * t
            best = min(best, (math.hypot(x - px, z - pz), px, pz))
        return best

    def free(self, x: float, z: float) -> bool:
        if not self.dry(x, z) or any(math.hypot(x - px, z - pz) < 0.7 for px, pz in self.taken):
            return False
        for obj in self.solid:
            ox, _, oz = obj["position"]
            w, _, d = obj["size"]
            if obj["kind"] == "tree":
                w = d = max(0.5, people.tree_width(obj))
            dx, dz = x - ox, z - oz
            if math.hypot(dx, dz) > math.hypot(w, d) / 2 + 0.5:
                continue
            cos, sin = math.cos(obj["rotation_y"]), math.sin(obj["rotation_y"])
            if abs(cos * dx - sin * dz) < w / 2 + 0.45 and abs(sin * dx + cos * dz) < d / 2 + 0.45:
                return False
        return True

    def beside(self, x: float, z: float, reach: float = 30) -> tuple[float, float]:
        """The nearest free spot to a point."""
        ring = 0.0
        while ring <= reach:
            steps = max(1, round(ring * 5))
            for step in range(steps):
                angle = step * math.tau / steps
                px, pz = x + math.sin(angle) * ring, z + math.cos(angle) * ring
                if self.free(px, pz):
                    return round(px, 2), round(pz, 2)
            ring += 0.5 if ring < 8 else 1.5
        raise CannotDirect("There is no free ground there to stand on.")

    def _front(self, obj: Object, words: str) -> Place:
        x, _, z = obj["position"]
        yaw, away = obj["rotation_y"], obj["size"][2] / 2 + 1.6
        spot = self.beside(
            x + math.sin(yaw) * away + math.cos(yaw) * 1.1, z + math.cos(yaw) * away - math.sin(yaw) * 1.1
        )
        return Place(*spot, yaw, words)

    def _at(self, obj: Object, words: str, near: tuple[float, float]) -> Place:
        """A step away from a thing, on the side that somebody comes from."""
        if obj["kind"] == "building":
            return self._front(obj, words)
        x, _, z = obj["position"]
        width = obj["size"][0] * 0.2 if obj["kind"] == "tree" else max(obj["size"][0], obj["size"][2]) / 2
        away, angle = width + 0.9, math.atan2(near[0] - x, near[1] - z)
        if obj["kind"] == "person":
            away, angle = 1.0, obj["rotation_y"]
        px, pz = self.beside(x + math.sin(angle) * away, z + math.cos(angle) * away)
        return Place(px, pz, math.atan2(x - px, z - pz) if obj["kind"] == "person" else angle, words)

    def bench(self, near: tuple[float, float]) -> Place | None:
        """The nearest seat that nobody has."""
        benches = sorted(
            (obj for obj in self.objects if self._is(obj, ("bench",))),
            key=lambda obj: math.dist(near, (obj["position"][0], obj["position"][2])),
        )
        for obj in benches:
            (x, _, z), yaw = obj["position"], obj["rotation_y"]
            for side in (0.24, -0.24) if obj["size"][0] > 1.7 else (0.0,):
                px, pz = x + math.cos(yaw) * side * obj["size"][0], z - math.sin(yaw) * side * obj["size"][0]
                if all(math.hypot(px - tx, pz - tz) > 0.5 for tx, tz in self.taken):
                    return Place(round(px, 2), round(pz, 2), yaw, "a bench", True)
        return None

    @staticmethod
    def _is(obj: Object, kinds: tuple[str, ...]) -> bool:
        return (
            obj["kind"] in kinds or obj.get("prop_kind") in kinds or (obj.get("asset") or {}).get("archetype") in kinds
        )

    def find(self, words: str, near: tuple[float, float], skip: str | None = None) -> Place:
        said = _bare(words)

        def nearest(some: list[Object]) -> Object:
            return min(some, key=lambda obj: math.dist(near, (obj["position"][0], obj["position"][2])))

        if said in ("here", "this", "it", "there") and self.selected and self.selected["id"] != skip:
            return self._at(self.selected, self._called(self.selected), near)
        labels = [obj for obj in self.objects if str(obj.get("label", "")).casefold() == said and obj["id"] != skip]
        if labels:
            obj = nearest(labels)
            return self._at(obj, self._called(obj), near)
        kind, _, number = said.rpartition(" ")
        if kind and number.isdecimal() and len(number) <= 6:
            kinds = self._matching(kind.removesuffix(" number"))
            if kinds and 1 <= int(number) <= len(kinds):
                obj = kinds[int(number) - 1]
                return self._at(obj, self._called(obj), near)
        if said in _MIDDLE:
            x, z = self.middle()
            px, pz = self.beside(x, z, 60)
            return Place(px, pz, math.atan2(near[0] - px, near[1] - pz), f"the {said}")
        if said in _WATER:
            return self._shore(near, f"the {said}")
        for kind, lines in (
            ("river", self.preview.get("rivers") or []),
            ("stream", self.preview.get("rivers") or []),
            ("road", self.preview.get("roads") or []),
            ("street", self.preview.get("roads") or []),
        ):
            if said in (kind, f"{kind}side", f"side of the {kind}", f"{kind} bank", f"{kind}bank"):
                if not lines:
                    raise CannotDirect(f"There is no {kind} in this world.")
                away, px, pz = min(self._from_line(line, *near) for line in lines)
                width = max(line["width_m"] for line in lines) / 2 + 1.4
                part = width / max(away, 0.01)
                x, z = self.beside(px + (near[0] - px) * part, pz + (near[1] - pz) * part)
                return Place(x, z, math.atan2(px - x, pz - z), f"the {kind}")
        others = _who(words, [obj for obj in self.people if obj["id"] != skip], None)
        if others:
            return self._at(others[0], self._called(others[0]), near)
        some = [obj for obj in self._matching(said) if obj["id"] != skip]
        if some:
            obj = self.selected if self.selected in some else nearest(some)
            return self._at(obj, f"the {said}", near)
        raise CannotDirect(
            f"I can't find {words.strip()} in this world. "
            'Click it first and say "here", or use a name from the list of things.'
        )

    def _matching(self, said: str) -> list[Object]:
        said = _bare(said)
        if (
            said in _BUILDINGS
            or said.removesuffix("s") in _BUILDINGS
            or re.sub(r"^(?:door|front|entrance) of (?:the )?", "", said) in _BUILDINGS
        ):
            return self.buildings
        kinds = _THINGS.get(said) or _THINGS.get(said.removesuffix("s"))
        return [obj for obj in self.objects if self._is(obj, kinds)] if kinds else []

    @staticmethod
    def _called(obj: Object) -> str:
        label = str(obj.get("label") or "there")
        return label if obj["kind"] == "person" or re.search(r"\d$", label) else f"the {label[0].lower()}{label[1:]}"

    def _shore(self, near: tuple[float, float], words: str) -> Place:
        water = self.preview.get("water") or {}
        level = water["level_m"] if water.get("visible") else None

        def wet(x: float, z: float) -> bool:
            return level is not None and max(abs(x), abs(z)) < self.edge and self.height(x, z) < level - 0.1

        reach = 4.0
        while reach < self.edge * 2:
            steps = max(8, round(reach))
            for step in range(steps):
                angle = step * math.tau / steps
                x, z = near[0] + math.sin(angle) * reach, near[1] + math.cos(angle) * reach
                if not wet(x, z):
                    continue
                # Steps back to the first dry ground on the way here.
                back = reach
                while back > 0 and not self.dry(near[0] + math.sin(angle) * back, near[1] + math.cos(angle) * back):
                    back -= 0.5
                if back > 0:
                    px, pz = self.beside(near[0] + math.sin(angle) * (back - 1), near[1] + math.cos(angle) * (back - 1))
                    return Place(px, pz, angle, words)
            reach += 3
        drawn = [feature for feature in self.preview.get("water_features") or [] if feature.get("kind") == "surface"]
        if drawn or self.preview.get("rivers"):
            if self.preview.get("rivers"):
                return self.find("river", near)
            x, _, z = drawn[0]["points"][0]
            px, pz = self.beside(x + drawn[0]["width"] / 2 + 1.5, z)
            return Place(px, pz, math.atan2(x - px, z - pz), words)
        raise CannotDirect(f"There is no {words.removeprefix('the ')} in this world.")


def find_place(
    project: Object, words: str, near: tuple[float, float], selected_id: str | None = None
) -> tuple[float, float]:
    """Where a place is that somebody names, seen from `near`. Raises CannotDirect when it isn't there."""
    place = _World(project, selected_id).find(words, near)
    return place.x, place.z


# --- Doing it ------------------------------------------------------------------------------------------

_DOES = {"stand": "standing", "talk": "talking", "wave": "waving", "sit": "sitting"}


def _listed(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _walk_words(places: list[Place], ends: Ends, many: bool) -> str:
    walk = "walk" if many else "walks"
    tail = {"back": " and back", "round": ", round and round", "stop": ""}[ends]
    return f"{walk} to {_listed([place.words for place in places])}{tail} in Play"


def _now(
    doing: people.Doing | None, places: list[Place], ends: Ends, seat: Place | None, many: bool, place: str = ""
) -> str:
    where = f" by {place}" if place else ""
    if doing == "walk":
        return _walk_words(places, ends, many)
    if doing == "stroll":
        return f"{'stroll' if many else 'strolls'} around{where} in Play"
    verb = "are" if many else "is"
    if doing == "sit" and seat:
        return f"{verb} sitting on a bench"
    return f"{verb} {_DOES[doing or 'stand']}{where}"


def carry_out(
    direction: Direction, project: Object, selected_id: str | None, looking_at: tuple[float, float] | None = None
) -> Directed:
    """The edits for one direction. Raises CannotDirect with words for the person who asked."""
    blueprint = EnvironmentBlueprint.model_validate(project["blueprint"])
    world = _World(project, selected_id, looking_at)
    directed = (
        _add(direction, world, blueprint)
        if isinstance(direction, AddPerson)
        else _direct(direction, world, selected_id, blueprint)
    )
    return directed


def expand(
    commands: list[Any], project: Object, selected_id: str | None, looking_at: tuple[float, float] | None = None
) -> tuple[SceneEditBatch, str | None, list[Any]]:
    """The edits for what the local AI answered, and a sentence when all of it was about people.

    Last come the edits that already have the right place."""
    plain: list[Any] = []
    said: list[str] = []
    placed: list[Any] = []
    for command in commands:
        if isinstance(command, (AddPerson, DirectPerson)):
            directed = carry_out(command, project, selected_id, looking_at)
            plain += directed.batch.commands
            placed += directed.batch.commands
            said.append(directed.reply)
        else:
            plain.append(command)
    return SceneEditBatch(commands=plain), " ".join(said) if len(said) == len(commands) else None, placed


def _route(visit: list[str], world: _World, start: tuple[float, float], skip: str | None) -> list[Place]:
    places: list[Place] = []
    for words in visit:
        near = (places[-1].x, places[-1].z) if places else start
        places.append(world.find(words, near, skip))
    return places


def _made(
    rng: random.Random,
    clothes: people.Wardrobe,
    age: people.Age | None,
    body: people.Body | None,
    role: str | None,
    wish: Looks,
) -> tuple[people.Person, float]:
    """Somebody of a kind, as the words want them. What the words leave open is thrown by the dice."""
    if years := wish.figure.get("years"):
        age = "child" if years < 14 else "elder" if years > 64 else "adult"
    look, height = people.new_person(rng, clothes, age, body)
    face = str(look.face)
    if wish:
        # Nobody asked for the hat, the backpack or the moustache that the dice would give them.
        look = look.model_copy(update={"hat": "none", "carries": "nothing", "beard": "none"})
    if role in _ROLES:
        usual = read_looks(_ROLES[role])
        look, height = wear(look, height, usual, face)
        wish.missing += [what for what in usual.missing if what not in wish.missing]
    return wear(look, height, wish, face)


def _add(ask: AddPerson, world: _World, blueprint: EnvironmentBlueprint) -> Directed:
    old, who = ask.who.casefold().startswith("old "), ask.who.casefold().removeprefix("old ").strip()
    if who not in _KINDS and who not in _ROLES:
        who = who.removesuffix("s")
    age, body = _KINDS.get(who, ("adult", None))
    role = who if who not in _KINDS else None
    chosen = world.selected["position"] if world.selected else None
    start = (chosen[0], chosen[2]) if chosen else world.looking_at or world.middle()
    sit = world.bench if ask.doing == "sit" else None
    if ask.near and not (sit and _bare(ask.near) in ("bench", "benches")):
        place = world.find(ask.near, start)
        start = (place.x, place.z)
    elif world.selected and not sit:
        place = world._at(world.selected, "here", start)
    else:
        x, z = world.beside(*start, 60)
        place = Place(x, z, 0.0, "")
    taken = {str(obj.get("label")) for obj in world.objects}
    commands: list[dict[str, Any]] = []
    names: list[str] = []
    routes: list[Place] = []
    seat: Place | None = None
    talk = ask.count > 1 and (ask.doing == "talk" or ask.doing is None)
    words = ", ".join(part for part in ("old" if old else "", ask.looks or "", ask.wearing or "") if part)
    wish = read_looks(_without_nouns(words))
    if not old and not role and age == "child" and "years" not in wish.figure:
        age = "child"
    said = f"old {who}" if old else who
    described = ask.looks or (f"{said} {ask.wearing}" if ask.wearing else said if old or role else "")
    body = ask.body or body or _BODIES.get(who) or _body_of(words)
    for number in range(ask.count):
        rng = random.Random(uuid.uuid4().hex)
        look, height = _made(rng, people.wardrobe(blueprint), age, body, role, wish)
        look = look.model_copy(update={"described": described[:600]})
        name = (
            ask.name
            if ask.name and ask.count == 1
            else role.capitalize()
            if role
            else people.new_name(rng, look.body, taken)
        )
        if name in taken:
            name = next(f"{name} {n}" for n in range(2, 10_000) if f"{name} {n}" not in taken)
        taken.add(name)
        seat = world.bench((place.x, place.z)) if sit else None
        if seat:
            x, z, turn = seat.x, seat.z, seat.turn
        elif talk and ask.count <= 6:
            # A ring, close enough to hear each other.
            ring, angle = 0.68 if ask.count < 4 else 0.95, place.turn + number * math.tau / ask.count
            x, z, turn = place.x + math.sin(angle) * ring, place.z + math.cos(angle) * ring, angle + math.pi
        else:
            (x, z), turn = world.beside(place.x, place.z), place.turn
        world.taken.append((x, z))
        visits = _route(ask.visit, world, (x, z), None)
        routes = visits or routes
        doing = "walk" if visits else ask.doing or ("talk" if talk else "stand")
        look = people.Person.model_validate(
            look.model_dump() | {"doing": doing, "route": [(p.x, p.z) for p in visits], "route_ends": ask.ends}
        )
        commands.append(
            {
                "type": "add_object",
                "kind": "person",
                "label": name,
                "position": [round(x, 2), round(world.height(x, z), 2), round(z, 2)],
                "size": [0.55, height, 0.4],
                "rotation_y": round(math.remainder(turn, math.tau), 3),
                "person": look.model_dump(),
                **({"role": role.capitalize()} if role else {}),
            }
        )
        names.append(name)
    many, where = ask.count > 1, f" by {place.words}" if place.words and place.words != "here" else ""
    who_words = _listed(names) if len(names) <= 4 else f"{len(names)} people"
    if role and not many and not ask.name:
        who_words = f"{'an' if role[0] in 'aeiou' else 'a'} {role}"
    told = [words for words in wish.said if words != role]
    reply = f"Added {who_words}{where}{f': {_listed(told)}' if told else ''}."
    if ask.doing or ask.visit:
        now = _now("walk" if ask.visit else ask.doing, routes, ask.ends, seat, many)
        reply += f" {'They' if many else f'The {role}' if role and not ask.name else names[0]} {now}."
    reply += _not_made(wish)
    recipe, about = None, ""
    if not many:
        noun = role or (who if who in _KINDS and who != "person" else str(look.body if age != "child" else "child"))
        recipe = Recipe(commands[0], age=age, body=body, role=role, noun=noun, words=words, reply=reply)
        about = ask.name or f"{'an' if noun[0] in 'aeiou' else 'a'} {noun}"
        about += f"{f': {_listed(told)}' if told else ''}.{_not_made(wish)}"
    return Directed(SceneEditBatch.model_validate({"commands": commands}), reply, recipe, about)


def _somebody_else(look: people.Person, role: str, blueprint: EnvironmentBlueprint) -> tuple[people.Person, float]:
    """Another person from the same words, who goes on with what this one was doing."""
    wish, rng = read_looks(_without_nouns(look.described)), random.Random(uuid.uuid4().hex)
    other, height = _made(rng, people.wardrobe(blueprint), look.age, look.body, role if role in _ROLES else None, wish)
    keep = {name: getattr(look, name) for name in ("doing", "route", "route_ends", "persona", "described")}
    return other.model_copy(update=keep), height


def _direct(ask: DirectPerson, world: _World, selected_id: str | None, blueprint: EnvironmentBlueprint) -> Directed:
    who = _who(ask.who, world.people, selected_id)
    if not who:
        raise CannotDirect(f"I don't know who {ask.who.strip()} is. Use a name, or click somebody first.")
    words = ", ".join(part for part in (ask.looks, ask.wearing) if part)
    wish = read_looks(words, worn=True)
    if words and not wish:
        plain = dress(people.Person.model_validate(who[0]["person"]), words)
        wish.change["jacket"] = plain.jacket
    many = len(who) > 1
    commands: list[dict[str, Any]] = []
    routes: list[Place] = []
    place = seat = None
    for obj in who:
        x, _, z = obj["position"]
        world.taken = [spot for spot in world.taken if spot != (x, z)]
        change: dict[str, Any] = {}
        look = before = people.Person.model_validate(obj["person"])
        height = obj["size"][1]
        if ask.again:
            look, height = _somebody_else(look, str(obj.get("detail") or "").casefold(), blueprint)
        if wish:
            look, height = wear(look, height, wish, str(look.face or obj["id"]))
        if height != obj["size"][1]:
            change["size"] = [0.55, height, 0.4]
        on_bench = ask.doing == "sit" and (not ask.near or _bare(ask.near) in ("bench", "benches"))
        moved = None
        if ask.near and not on_bench:
            place = moved = world.find(ask.near, (x, z), obj["id"])
            if (
                ask.doing == "sit"
                and (near_seat := world.bench((moved.x, moved.z)))
                and math.dist((moved.x, moved.z), (near_seat.x, near_seat.z)) < 8
            ):
                seat = moved = near_seat
        elif on_bench:
            found = world.bench((x, z))
            # Without a bench close by they sit on the ground where they are.
            if found and (ask.near or math.dist((x, z), (found.x, found.z)) < 25):
                seat = moved = found
        if moved:
            x, z = moved.x, moved.z
            change |= {
                "position": [x, round(world.height(x, z), 2), z],
                "rotation_y": round(math.remainder(moved.turn, math.tau), 3),
            }
        world.taken.append((x, z))
        if ask.visit:
            routes = _route(ask.visit, world, (x, z), obj["id"])
            look = look.model_copy(
                update={"doing": "walk", "route": [(p.x, p.z) for p in routes], "route_ends": ask.ends}
            )
        elif ask.doing:
            look = look.model_copy(update={"doing": ask.doing})
        if ask.name and not many:
            change["label"] = ask.name
        if look != before:
            change["person"] = look.model_dump()
        if change:
            commands.append({"type": "update_object", "object_id": obj["id"], **change})
    company = None
    if ask.doing == "talk" and ask.near and (others := _who(ask.near, world.people, selected_id)):
        # Whoever they talk to talks as well, unless they are busy walking.
        company = others[0]
        listener = people.Person.model_validate(company["person"])
        if listener.doing in ("stand", "sit", "wave") and company not in who:
            change = {"person": listener.model_copy(update={"doing": "talk"}).model_dump()}
            commands.append({"type": "update_object", "object_id": company["id"], **change})
    name = (
        _listed([str(obj["label"]) for obj in who])
        if len(who) <= 3
        else "Everyone"
        if len(who) == len(world.people)
        else f"{len(who)} people"
    )
    many = many and name != "Everyone"
    by = place.words if place and not seat else ""
    if not commands:
        doing = _now("walk" if ask.visit else ask.doing, routes, ask.ends, seat, many, by)
        same = f"{name} already {doing}." if ask.doing or ask.visit else f"{name} already looks like that."
        raise CannotDirect(same + _not_made(wish))
    said = []
    if ask.name:
        said.append(f"{name} is called {ask.name} now")
        name = ask.name
    if ask.again:
        said.append(
            f"{name} is somebody else now, made from the same words"
            if who[0]["person"].get("described")
            else f"{name} is somebody else now"
        )
    if words:
        told = [word for word in wish.said if word]
        said.append(f"Changed {name}: {_listed(told)}" if told else f"{name} {'have' if many else 'has'} new clothes")
    if ask.visit or ask.doing:
        now = _now("walk" if ask.visit else ask.doing, routes, ask.ends, seat, many, "" if company else by)
        said.append(f"{name} {now} to {company['label']}" if company else f"{name} {now}")
    elif place:
        said.append(f"{name} {'are' if many else 'is'} by {place.words} now")
    recipe, reply, about = None, ". ".join(said) + "." + _not_made(wish), ""
    if ask.again and not many and not (wish or ask.visit or ask.doing or ask.near or ask.name):
        # Somebody else in the same place, from the same words.
        look, role = people.Person.model_validate(who[0]["person"]), str(who[0].get("detail") or "").casefold()
        command = {name: who[0][name] for name in ("person", "size")} | {
            "type": "update_object", "object_id": who[0]["id"]
        }  # fmt: skip
        recipe = Recipe(
            command,
            age=look.age,
            body=look.body,
            role=role if role in _ROLES else None,
            noun=role or str(look.body),
            words=look.described,
            reply=reply,
        )
        about = f"somebody else in the place of {name}."
    return Directed(SceneEditBatch.model_validate({"commands": commands}), reply, recipe, about)


def designed(recipe: Recipe, design: Object, project: Object, looking_at: tuple[float, float] | None = None) -> Object:
    """The edit that puts a picked design in the world, where there is room for it now."""
    command = dict(recipe.command)
    kept = {name: command["person"].get(name) for name in ("doing", "route", "route_ends", "persona", "described")}
    look = people.Person.model_validate(design["person"]).model_dump()
    command["person"] = look | {name: value for name, value in kept.items() if value is not None}
    command["size"] = [command["size"][0], float(design["height"]), command["size"][2]]
    if command["type"] != "add_object":
        if all(obj["id"] != command["object_id"] for obj in project["preview"]["objects"]):
            raise CannotDirect("Whoever this was for isn't in the world any more.")
        return command
    world = _World(project, None, looking_at)
    taken = {str(obj.get("label")) for obj in world.objects}
    if command["label"] in taken:
        name = command["label"]
        command["label"] = next(f"{name} {n}" for n in range(2, 10_000) if f"{name} {n}" not in taken)
    x, _, z = command["position"]
    if any(math.dist((x, z), (obj["position"][0], obj["position"][2])) < 0.5 for obj in world.people):
        x, z = world.beside(x, z)
        command["position"] = [x, round(world.height(x, z), 2), z]
    return command
