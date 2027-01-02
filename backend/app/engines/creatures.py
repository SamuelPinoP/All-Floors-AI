"""Creatures that the studio models itself (#442): what each is called, how large it is, its colors and how it fights.

`frontend/src/viewport/creatures/kinds.ts` builds their bodies from the same names. A test compares both. Saved with a
creature is only what somebody chose about it. What its kind usually has stands over there.
"""

from __future__ import annotations

from typing import Any, Literal, NamedTuple

from pydantic import BaseModel, ConfigDict, Field

HEX = r"^#[0-9a-fA-F]{6}$"
Coat = Literal["fur", "hide", "scales", "bone", "shell", "metal", "bark", "jelly", "stone", "ice"]
Horns = Literal["none", "short", "curved", "ram", "long", "antlers", "crown", "nose"]
Weapon = Literal["none", "club", "sword", "axe", "hammer", "spear", "dagger", "bow", "staff", "scythe"]


class Kind(NamedTuple):
    """One kind of creature."""

    name: str
    # The words that mean it, for one of them.
    said: str
    # Width, height and length in metres. The height is that of its head, without ears and horns.
    size: tuple[float, float, float]
    # Its back, its belly, its marks, and its eyes.
    colors: tuple[str, str, str, str]
    foe: dict[str, Any]
    # How it's built: on four legs, two or many, without legs, or soft all through.
    form: Literal["beast", "biped", "bug", "snake", "blob"] = "beast"


def _casts(element: str, count: int | None = None, **more: Any) -> dict[str, Any]:
    return {"how": "cast", "element": element} | ({"count": count} if count else {}) | more


_BITE, _LEAP, _THROW = {"how": "strike"}, {"how": "charge"}, {"how": "throw"}


def _foe(health: float, speed: float, strength: float, *attacks: dict[str, Any], **more: Any) -> dict[str, Any]:
    return {"health": health, "speed": speed, "strength": strength, "attacks": list(attacks or (_BITE,))} | more


# fmt: off
KINDS: dict[str, Kind] = {
    "wolf": Kind("Wolf", r"(?:dire |grey |gray )?wol(?:f|ves)|dogs?|hounds?|coyotes?|jackals?|hyenas?", (0.45, 0.95, 1.6),
                 ("#9c9184", "#d6cbb8", "#3d342c", "#c99a35"), _foe(90, 5.5, 12, _BITE, _LEAP, notice=30, hears=14)),
    "hellhound": Kind("Hellhound", r"hell ?hounds?|fire (?:dogs?|hounds?|wol(?:f|ves))|demon dogs?", (0.7, 1.35, 2.4),
                      ("#2b2320", "#4a2a20", "#100d0c", "#ff6a1c"),
                      _foe(220, 5.5, 20, _BITE, _LEAP, _casts("fire", 1), tough=["fire"], weak=["ice"])),
    "fox": Kind("Fox", r"fox(?:es)?", (0.3, 0.6, 1.1), ("#b5642c", "#efe6d8", "#241a15", "#c98a2a"),
                _foe(40, 6, 6, _BITE, _LEAP, hears=16)),
    "tiger": Kind("Tiger", r"tigers?|big cats?", (0.6, 1.1, 2.6), ("#bc793c", "#ddceb8", "#241e1d", "#c9a63a"),
                  _foe(180, 6, 24, _LEAP, _BITE)),
    "lion": Kind("Lion", r"lions?|lioness(?:es)?", (0.7, 1.25, 2.6), ("#b88f58", "#dccbaa", "#4a3320", "#c98f2a"),
                 _foe(200, 5.5, 24, _LEAP, _BITE)),
    "leopard": Kind("Leopard", r"leopards?|jaguars?|cheetahs?|lynx(?:es)?", (0.45, 0.85, 2.2),
                    ("#b89059", "#ddceb8", "#271f1d", "#9fb04a"), _foe(110, 7, 16, _LEAP, _BITE)),
    "panther": Kind("Panther", r"(?:black )?panthers?|cats?", (0.45, 0.9, 2.3), ("#26262a", "#34343a", "#0c0c0e", "#b9c83a"),
                    _foe(120, 7, 18, _LEAP, _BITE)),
    "sabertooth": Kind("Sabertooth", r"sab(?:er|re)[- ]?(?:tooth(?:ed)?)(?: (?:tigers?|cats?))?s?", (0.75, 1.35, 2.5),
                       ("#a5794a", "#d8c6a4", "#3a2818", "#d0a030"), _foe(260, 5.5, 30, _LEAP, _BITE)),
    "bear": Kind("Bear", r"(?:brown |grizzly |polar |black )?bears?|grizzl(?:y|ies)", (1.05, 1.6, 2.6),
                 ("#523a27", "#695038", "#302219", "#4a2a14"), _foe(380, 3.8, 32, _BITE, _LEAP)),
    "boar": Kind("Boar", r"(?:wild )?(?:boars?|pigs?|hogs?)", (0.65, 1.0, 1.9), ("#524235", "#655545", "#241f1d", "#7a3a18"),
                 _foe(160, 5, 18, _LEAP, _BITE)),
    "ram": Kind("Ram", r"rams?|goats?|ibex(?:es)?|sheep", (0.45, 1.05, 1.5), ("#9e8e79", "#c4b8a6", "#3f352c", "#c9a63a"),
                _foe(110, 5, 16, _LEAP, _BITE)),
    "deer": Kind("Stag", r"deers?|stags?|elks?|moose|reindeers?", (0.55, 1.6, 1.6), ("#8a6242", "#cdb698", "#3a281c", "#2a1a10"),
                 _foe(120, 6, 14, _LEAP, _BITE)),
    "bull": Kind("Bull", r"bulls?|buffalo(?:e?s)?|bison|ox(?:en)?|cows?", (0.95, 1.6, 2.7),
                 ("#4a3426", "#6b4f3b", "#1e1612", "#3a1a10"), _foe(360, 5, 30, _LEAP, _BITE)),
    "rat": Kind("Giant rat", r"(?:giant )?rats?|mouse|mice|rodents?", (0.4, 0.6, 1.8), ("#4d423a", "#766559", "#593f38", "#8a2018"),
                _foe(40, 5, 7, _BITE, hears=14)),
    "dragon": Kind("Dragon", r"dragons?|drakes?", (2.4, 3.4, 7.6), ("#6f2922", "#ad8659", "#271919", "#ffb52e"),
                   _foe(900, 4, 34, _casts("fire", 3), _BITE, moves="fly", notice=45, tough=["fire"], weak=["ice"])),
    "wyvern": Kind("Wyvern", r"wyverns?", (1.9, 2.7, 5.4), ("#3f5a46", "#9a9a6a", "#1a231c", "#e0c030"),
                   _foe(420, 5, 24, _LEAP, _BITE, moves="fly", notice=45)),
    "crocodile": Kind("Crocodile", r"crocodiles?|alligators?|crocs?|gators?", (0.75, 0.75, 4.3),
                      ("#4a5238", "#a39a70", "#23271b", "#c9b030"), _foe(260, 3, 34, _BITE, _LEAP)),
    "lizard": Kind("Giant lizard", r"(?:giant )?lizards?|iguanas?|salamanders?|komodo dragons?|geckos?", (0.5, 0.8, 3.4),
                   ("#5d7a3c", "#b5b070", "#26331c", "#e0a020"), _foe(140, 4.5, 16, _BITE, _LEAP)),
    "griffin": Kind("Griffin", r"gr(?:i|y)(?:ff|ph)[io]ns?|hippogri(?:ff|ph)s?", (1.3, 2.1, 3.3),
                    ("#ad8e61", "#dacbb1", "#503f30", "#e0a020"), _foe(360, 5.5, 26, _LEAP, _BITE, moves="fly", notice=45)),
    "eagle": Kind("Giant eagle", r"(?:giant )?(?:eagles?|hawks?|falcons?|birds?|crows?|ravens?|vultures?|owls?|phoenix(?:es)?)",
                  (0.8, 1.2, 1.9), ("#594535", "#cec5b5", "#302721", "#e0a020"),
                  _foe(110, 6.5, 14, _LEAP, _BITE, moves="fly", notice=60)),
    "bat": Kind("Giant bat", r"(?:giant |vampire )?bats?", (0.6, 0.75, 1.1), ("#382f29", "#553f35", "#211919", "#ff3010"),
                _foe(35, 5.5, 6, _LEAP, _BITE, moves="fly", hears=25)),
    "spider": Kind("Giant spider", r"(?:giant )?(?:spiders?|tarantulas?|arachnids?)", (1.9, 0.85, 1.9),
                   ("#483529", "#956135", "#1d1816", "#3a1a10"), _foe(110, 4.5, 14, _LEAP, _BITE, moves="crawl"), "bug"),
    "widow": Kind("Black widow", r"(?:giant )?(?:black widows?|widow spiders?)", (2.2, 0.85, 1.9),
                  ("#1d1b1d", "#a01c18", "#0d0d0d", "#c01810"), _foe(90, 5, 18, _LEAP, _BITE, moves="crawl"), "bug"),
    "scorpion": Kind("Giant scorpion", r"(?:giant )?scorpions?", (2.0, 0.8, 2.6), ("#5f4024", "#957345", "#271912", "#3a1a10"),
                     _foe(200, 3.6, 22, _BITE, moves="crawl", tough=["fire"]), "bug"),
    "crab": Kind("Giant crab", r"(?:giant )?(?:crabs?|lobsters?)", (2.8, 0.85, 2.4), ("#a8452a", "#dcb48a", "#4a1c12", "#1c1210"),
                 _foe(260, 3, 20, _BITE, moves="crawl", weak=["lightning"]), "bug"),
    "beetle": Kind("Giant beetle", r"(?:giant )?(?:beetles?|bugs?|cockroach(?:es)?|scarabs?)", (2.0, 0.85, 2.0),
                   ("#1d423c", "#596f3f", "#121d19", "#201008"), _foe(220, 3.2, 16, _LEAP, _BITE, moves="crawl"), "bug"),
    "ant": Kind("Giant ant", r"(?:giant )?(?:ants?|termites?|insects?)", (1.5, 0.85, 1.9), ("#6f351f", "#814b27", "#301610", "#201008"),
                _foe(70, 4.5, 10, _BITE, moves="crawl"), "bug"),
    "snake": Kind("Giant snake", r"(?:giant )?(?:snakes?|serpents?|pythons?|boas?|anacondas?|vipers?)", (0.9, 0.9, 2.7),
                  ("#6b6a3c", "#c3b88a", "#2c2a1c", "#d0a020"), _foe(110, 3.4, 16, _BITE, moves="crawl"), "snake"),
    "cobra": Kind("King cobra", r"(?:king |giant )?cobras?", (0.9, 1.2, 2.9), ("#6f593c", "#bca67c", "#35271d", "#c98a1a"),
                  _foe(120, 3.4, 20, _BITE, moves="crawl"), "snake"),
    "rattlesnake": Kind("Rattlesnake", r"(?:giant )?rattle ?snakes?|rattlers?", (0.8, 0.8, 2.3),
                        ("#a08a62", "#d6c8a2", "#4a3823", "#c9a63a"), _foe(70, 3.4, 18, _BITE, moves="crawl"), "snake"),
    "sea_serpent": Kind("Sea serpent", r"(?:sea|water) (?:serpents?|snakes?|monsters?)|leviathans?|hydras?", (1.8, 2.9, 6.4),
                        ("#2c5a66", "#a9c2a8", "#14282e", "#ffd24a"),
                        _foe(520, 3.4, 30, _BITE, _casts("ice", 5), moves="crawl", tough=["ice"], weak=["lightning"]), "snake"),
    "worm": Kind("Giant worm", r"(?:giant |sand )?worms?", (2.0, 3.4, 6.8), ("#7c5f4d", "#9e7c69", "#453027", "#1a0f0a"),
                 _foe(600, 2.6, 36, _BITE, _THROW, moves="crawl", notice=0, hears=30), "snake"),
    "slime": Kind("Slime", r"slimes?|blobs?|ooz(?:e|es)|jell(?:y|ies)|gelatinous (?:cubes?|blobs?)|puddings?", (1.5, 1.2, 1.5),
                  ("#3f9545", "#59b359", "#193f19", "#101010"), _foe(160, 2.2, 12, _BITE, _LEAP, weak=["fire"]), "blob"),
    "ogre": Kind("Ogre", r"ogres?|ogress(?:es)?|giants?|cyclops(?:es)?", (1.9, 2.8, 1.2), ("#797c59", "#9b9573", "#3f3f30", "#d8a02a"),
                 _foe(420, 2.2, 32, _BITE, _THROW), "biped"),
    "troll": Kind("Troll", r"(?:cave |bridge |swamp )?trolls?", (1.9, 2.9, 1.3), ("#5f6e66", "#8d978b", "#2a322e", "#e0b030"),
                  _foe(480, 2.5, 30, _BITE, _THROW, weak=["fire"]), "biped"),
    "orc": Kind("Orc", r"orcs?|uruks?|hobgoblins?|barbarian monsters?", (1.2, 2.0, 0.9), ("#5c7345", "#87915f", "#2b3722", "#d03a18"),
                _foe(220, 3.2, 22, _BITE, _LEAP), "biped"),
    "goblin": Kind("Goblin", r"goblins?|gremlins?|kobolds?|imps?", (0.6, 1.25, 0.6), ("#617c3f", "#899559", "#303f27", "#ffd020"),
                   _foe(60, 4.5, 9, _BITE, _THROW), "biped"),
    "demon": Kind("Demon", r"demons?|devils?|fiends?|balrogs?|arch[- ]?demons?", (1.7, 2.7, 1.4), ("#7c2922", "#954538", "#301616", "#ff7a10"),
                  _foe(480, 3, 28, _casts("fire", 2), _BITE, tough=["fire"], weak=["ice"]), "biped"),
    "gargoyle": Kind("Gargoyle", r"gargoyles?", (1.4, 1.9, 1.2), ("#8b8d8c", "#a3a4a0", "#4a4b4b", "#ff9a3c"),
                     _foe(300, 3.5, 22, _LEAP, _BITE, moves="fly", tough=["fire", "ice"], weak=["stone"]), "biped"),
    "zombie": Kind("Zombie", r"zombies?|undead|ghouls?|walking dead|mumm(?:y|ies)|walkers?", (0.75, 1.75, 0.5),
                   ("#7e8a72", "#98a088", "#4a3b34", "#d8d8c0"), _foe(110, 1.3, 14, _BITE, hears=18, weak=["fire"]), "biped"),
    "yeti": Kind("Yeti", r"yetis?|bigfoots?|sasquatch(?:es)?|ape[- ]?m[ae]n|apes?|gorillas?|snow monsters?|abominable snowm[ae]n",
                 (1.8, 2.6, 1.2), ("#d9dde0", "#eef0f0", "#8e98a2", "#5ab4ff"),
                 _foe(400, 3, 28, _BITE, _THROW, tough=["ice"], weak=["fire"]), "biped"),
    "minotaur": Kind("Minotaur", r"minotaurs?|bull[- ]?m[ae]n", (1.5, 2.4, 1.1), ("#523c2c", "#69523f", "#271d19", "#b01c0c"),
                     _foe(420, 3.2, 32, _LEAP, _BITE), "biped"),
    "werewolf": Kind("Werewolf", r"werewol(?:f|ves)|wolf[- ]?m[ae]n|lycans?", (1.2, 2.1, 1.0), ("#423f3f", "#65615d", "#211f1f", "#e8a020"),
                     _foe(260, 5, 24, _LEAP, _BITE, hears=18), "biped"),
    "ratman": Kind("Ratman", r"rat[- ]?m[ae]n|wererats?|skaven", (0.9, 1.55, 0.9), ("#5a4b3e", "#8a7767", "#3a2a24", "#c02818"),
                   _foe(90, 4.5, 12, _BITE), "biped"),
    "lizardman": Kind("Lizardman", r"lizard[- ]?(?:m[ae]n|folk|warriors?)|reptil(?:e[- ]?m[ae]n|ians?)|dragon[- ]?(?:m[ae]n|born|kin)|nagas?",
                      (1.1, 2.0, 1.2), ("#4f6b3e", "#b3aa72", "#22301c", "#e8b020"), _foe(200, 3.5, 20, _BITE, tough=["ice"]), "biped"),
    "skeleton": Kind("Skeleton", r"skeletons?|bone (?:warriors?|soldiers?|m[ae]n)|skeletal (?:warriors?|soldiers?|knights?)",
                     (0.9, 1.8, 0.6), ("#c5baa2", "#c5baa2", "#6f5d45", "#48c8ff"), _foe(90, 3, 14, _BITE, tough=["ice"]), "biped"),
    "lich": Kind("Lich", r"lich(?:es)?|necromancers?|skeleton (?:kings?|mages?|wizards?|lords?)|undead (?:kings?|mages?|wizards?)",
                 (1.0, 2.1, 0.7), ("#b8ae94", "#b8ae94", "#5c4c3a", "#9a5bff"),
                 _foe(360, 2.4, 22, _casts("ice", 6), _casts("lightning"), keeps=10, tough=["ice"]), "biped"),
    "knight": Kind("Knight", r"(?:armou?red |black |dark |evil |haunted |living |iron )?(?:knights?|(?:living|haunted|cursed|animated)\s+armou?r|paladins?|crusaders?)|suits? of armou?r",
                   (1.1, 1.95, 0.7), ("#9b9b9e", "#9b9b9e", "#272729", "#ff4a1c"),
                   _foe(300, 2.4, 24, _BITE, tough=["fire"], weak=["lightning"]), "biped"),
    "robot": Kind("Robot", r"robots?|androids?|mech(?:a|as|s)?|machines?|cyborgs?|automatons?|droids?|war machines?", (1.1, 2.2, 0.7),
                  ("#adb1b5", "#adb1b5", "#27272b", "#4db8ff"),
                  _foe(340, 2.8, 22, _casts("lightning"), _BITE, weak=["lightning"], tough=["fire"]), "biped"),
    "treant": Kind("Tree giant", r"treants?|ents?|tree (?:giants?|monsters?|m[ae]n|folk|creatures?|people)|(?:walking|living|evil|angry) trees?",
                   (2.6, 4.2, 1.9), ("#524538", "#3f6127", "#30271e", "#ffb040"),
                   _foe(700, 1.6, 34, _BITE, _THROW, weak=["fire"], tough=["lightning", "ice"]), "biped"),
}
# fmt: on


# What each of them sounds like. What isn't here growls.
_VOICES = {
    "hiss": "crocodile lizard spider widow scorpion crab beetle ant snake cobra rattlesnake sea_serpent worm lizardman",
    "dead": "zombie skeleton lich", "slime": "slime", "metal": "knight robot", "wood": "treant", "bird": "eagle bat griffin",
    "stone": "gargoyle",
}
_VOICE = {name: voice for voice, names in _VOICES.items() for name in names.split()}
for _name, _kind in KINDS.items():
    _kind.foe["voice"] = _VOICE.get(_name, "beast")


class CreatureLook(BaseModel):
    """What somebody chose about a creature. Numbers are next to its kind's own, where 1 is as it usually is."""

    model_config = ConfigDict(extra="forbid")

    kind: str | None = Field(default=None, max_length=24)
    coat: Coat | None = None
    pattern: Literal["plain", "saddle", "stripes", "spots", "patches"] | None = None
    bulk: float | None = Field(default=None, ge=0.4, le=2.5, allow_inf_nan=False)
    head: float | None = Field(default=None, ge=0.4, le=2.5, allow_inf_nan=False)
    legs: float | None = Field(default=None, ge=0.4, le=2, allow_inf_nan=False)
    arms: float | None = Field(default=None, ge=0.5, le=2, allow_inf_nan=False)
    neck: float | None = Field(default=None, ge=0.4, le=2.5, allow_inf_nan=False)
    tail: float | None = Field(default=None, ge=0, le=2.5, allow_inf_nan=False)
    hair: float | None = Field(default=None, ge=0, le=3, allow_inf_nan=False)
    horns: Horns | None = None
    horn_size: float | None = Field(default=None, ge=0.3, le=3, allow_inf_nan=False)
    wings: Literal["none", "skin", "feathers"] | None = None
    wing_size: float | None = Field(default=None, ge=0.4, le=2.5, allow_inf_nan=False)
    spikes: Literal["none", "spikes", "plates"] | None = None
    weapon: Weapon | None = None
    weapon_size: float | None = Field(default=None, ge=0.5, le=2, allow_inf_nan=False)
    shield: bool | None = None
    # How much of it is under plates of metal, and how much of its metal is rust.
    armor: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    rust: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    eyes: Literal["calm", "glow"] | None = None
    cloth: str | None = Field(default=None, pattern=HEX)
    metal: str | None = Field(default=None, pattern=HEX)
    # Its horns and claws, and the skin or feathers of its wings.
    horn_color: str | None = Field(default=None, pattern=HEX)
    wing_color: str | None = Field(default=None, pattern=HEX)
    # Its belly, its marks and its eyes. The back is the object's own color.
    belly: str | None = Field(default=None, pattern=HEX)
    marks: str | None = Field(default=None, pattern=HEX)
    iris: str | None = Field(default=None, pattern=HEX)


# Which of its colors is kept under which name of a model.
_TONES = {"belly": "trim", "marks": "glass", "iris": "glow"}
_KEPT = ("body", "trim", "glass", "glow")
_CHOSEN = tuple(name for name in CreatureLook.model_fields if name not in (*_TONES, "kind"))


def kind_of(name: Any) -> str:
    return name if name in KINDS else "wolf"


def _mixed(one: str, other: str, share: float) -> str:
    pairs = ((int(one[at : at + 2], 16), int(other[at : at + 2], 16)) for at in (1, 3, 5))
    return "#" + "".join(f"{round(a + (b - a) * share):02x}" for a, b in pairs)


def tones(color: str) -> dict[str, str]:
    """The colors that go with a back of this one: a paler belly and darker marks."""
    return {"trim": _mixed(color, "#f1e7d4", 0.38), "glass": _mixed(color, "#0c0a0a", 0.74)}


def made(asked: dict[str, Any] | None, color: str | None = None) -> tuple[dict[str, Any], dict[str, str]]:
    """The choices behind a new creature, and its colors. Without a color it has its kind's own."""
    asked = {key: value for key, value in (asked or {}).items() if value is not None}
    kind = kind_of(asked.get("kind"))
    body, belly, marks, eyes = KINDS[kind].colors
    materials = {"body": color or body, "trim": belly, "glass": marks, "glow": eyes}
    if color:
        materials |= tones(color)
    materials |= {name: asked[tone] for tone, name in _TONES.items() if tone in asked}
    return {"kind": kind} | {name: asked[name] for name in _CHOSEN if name in asked}, materials


def changed(asset: dict[str, Any], change: dict[str, Any]) -> None:
    """Takes a change into the recipe of a creature. Another kind brings its own shape, and keeps what was chosen."""
    change = {key: value for key, value in change.items() if value is not None}
    params, materials = asset["params"], asset["materials"]
    if "kind" in change:
        old, new = KINDS[kind_of(params.get("kind"))].colors, KINDS[kind_of(change["kind"])].colors
        if all(materials.get(name) == color for name, color in zip(_KEPT, old, strict=True)):
            materials |= dict(zip(_KEPT, new, strict=True))
        params["kind"] = kind_of(change["kind"])
    params |= {name: change[name] for name in _CHOSEN if name in change}
    materials |= {name: change[tone] for tone, name in _TONES.items() if tone in change}


def fights_as(foe: dict[str, Any], old: Any, new: Any) -> dict[str, Any]:
    """How one fights that turned into another kind: like that, and what somebody changed stays."""
    was, usual = KINDS[kind_of(old)].foe, KINDS[kind_of(new)].foe
    own = {name: value for name, value in foe.items() if value != was.get(name)}
    return {name: value for name, value in usual.items() if name in was or name not in foe} | own


def sized(kind: str, height: float) -> list[float]:
    """Its box at a height. It grows as a whole."""
    width, tall, long = KINDS[kind_of(kind)].size
    return [round(each * height / tall, 2) for each in (width, tall, long)]
