"""Other ways for a creature to be, for the designs of one that somebody described (#442).

Tables only: `enemy_designs` makes enemies of them.
"""

from __future__ import annotations

from typing import Any


def casts(
    element: str, count: int | None = None, moves: str | None = None, color: str | None = None
) -> dict[str, Any]:
    more = {"element": element, "count": count, "moves": moves, "color": color}
    return {"how": "cast"} | {name: value for name, value in more.items() if value}


STRIKE, CHARGE, THROW = ({"how": how} for how in ("strike", "charge", "throw"))
ARROW = {"how": "throw", "thrown": "arrow"}
# fmt: off
# A name around what it's called, how large, what changes about its looks, and what about
# how it fights, where numbers are next to its kind's own. `full` names an element that it's full of.
TAKES: dict[str, tuple[tuple[str, float, dict[str, Any], dict[str, Any], str | None], ...]] = {
    "beast": (
        ("Great {}", 1.35, {"bulk": 1.3, "hair": 1.4}, {"health": 1.9, "strength": 1.4, "speed": 0.9}, None),
        ("Lean {}", 0.9, {"bulk": 0.72, "legs": 1.14}, {"health": 0.7, "speed": 1.3}, None),
        ("Horned {}", 1.1, {"horns": "curved", "horn_size": 1.3}, {"health": 1.2, "attacks": [CHARGE, STRIKE]}, None),
        ("Spined {}", 1.15, {"spikes": "spikes", "bulk": 1.15}, {"health": 1.4, "weak": ["lightning"]}, None),
        ("Winged {}", 1.05, {"wings": "skin", "wing_size": 1.2}, {"moves": "fly", "attacks": [CHARGE, STRIKE]}, None),
        ("Frost {}", 1.1, {}, {"health": 1.3}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.3}, "fire"),
        ("Shadow {}", 1.0, {"hair": 1.3}, {"speed": 1.25, "hears": 20, "attacks": [CHARGE, STRIKE]}, "shadow"),
        ("Young {}", 0.6, {"head": 1.25, "bulk": 0.85}, {"health": 0.5, "speed": 1.2, "strength": 0.6}, None),
        ("Giant {}", 2.1, {"bulk": 1.25}, {"health": 3.0, "strength": 1.7, "speed": 0.8}, None),
    ),
    "biped": (
        ("Armored {}", 1.05, {"armor": 1.0, "shield": True}, {"health": 1.6, "speed": 0.8}, None),
        ("{} brute", 1.35, {"bulk": 1.45, "weapon": "hammer", "shield": False}, {"health": 2.0, "strength": 1.5, "speed": 0.8}, None),
        ("{} archer", 0.97, {"weapon": "bow", "bulk": 0.85, "shield": False}, {"keeps": 11, "attacks": [ARROW, STRIKE], "health": 0.7}, None),
        ("{} shaman", 1.0, {"weapon": "staff", "horns": "crown", "shield": False},
         {"keeps": 10, "attacks": [casts("lightning"), casts("ice", 5)], "health": 0.8}, None),
        ("{} raider", 0.95, {"weapon": "axe", "bulk": 0.9}, {"speed": 1.4, "health": 0.8, "attacks": [CHARGE, STRIKE]}, None),
        ("{} reaper", 1.15, {"weapon": "scythe", "eyes": "glow"}, {"strength": 1.5, "speed": 0.95}, "shadow"),
        ("Horned {}", 1.15, {"horns": "curved", "horn_size": 1.5, "bulk": 1.15}, {"health": 1.4, "attacks": [CHARGE, STRIKE]}, None),
        ("Frost {}", 1.1, {"horns": "crown"}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {"spikes": "spikes"}, {"health": 1.2}, "fire"),
        ("Giant {}", 2.0, {"bulk": 1.2}, {"health": 3.0, "strength": 1.7, "speed": 0.75, "attacks": [STRIKE, THROW]}, None),
        ("Gaunt {}", 1.1, {"bulk": 0.68, "arms": 1.25}, {"health": 0.75, "speed": 1.35, "hears": 20}, None),
        ("Spined {}", 1.15, {"spikes": "spikes", "bulk": 1.2}, {"health": 1.5}, None),
        ("Young {}", 0.6, {"head": 1.2}, {"health": 0.45, "strength": 0.6, "speed": 1.35}, None),
    ),
    "bug": (
        ("Brood {}", 1.8, {"bulk": 1.35}, {"health": 2.6, "strength": 1.5, "speed": 0.8}, None),
        ("Long-legged {}", 1.25, {"legs": 1.5, "bulk": 0.75}, {"speed": 1.35, "health": 0.8}, None),
        ("Little {}", 0.5, {}, {"health": 0.4, "strength": 0.5, "speed": 1.3}, None),
        ("Horned {}", 1.2, {"horns": "nose", "horn_size": 1.4, "bulk": 1.2}, {"health": 1.5, "attacks": [CHARGE, STRIKE]}, None),
        ("Hairy {}", 1.1, {"coat": "fur", "hair": 1.5}, {"health": 1.2, "hears": 20}, None),
        ("Frost {}", 1.15, {"coat": "shell"}, {"health": 1.3}, "ice"), ("Ember {}", 1.15, {"coat": "shell"}, {"health": 1.3}, "fire"),
        ("Venom {}", 1.0, {"coat": "shell"}, {"strength": 1.6, "attacks": [CHARGE, STRIKE]}, "poison"),
    ),
    "snake": (
        ("Coiled {}", 1.5, {"bulk": 1.35, "tail": 1.3}, {"health": 2.0, "strength": 1.4, "speed": 0.85}, None),
        ("Quick {}", 0.75, {"bulk": 0.75, "tail": 1.2}, {"health": 0.6, "speed": 1.5}, None),
        ("Horned {}", 1.15, {"horns": "short", "horn_size": 1.5}, {"health": 1.3, "attacks": [CHARGE, STRIKE]}, None),
        ("Spined {}", 1.25, {"spikes": "plates"}, {"health": 1.5}, None),
        ("Frost {}", 1.1, {}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.2}, "fire"),
        ("Venom {}", 1.0, {}, {"strength": 1.6}, "poison"),
    ),
    "blob": (
        ("Great {}", 1.9, {"bulk": 1.3}, {"health": 3.0, "strength": 1.6, "speed": 0.8}, None),
        ("Little {}", 0.45, {}, {"health": 0.4, "speed": 1.6, "strength": 0.5, "attacks": [CHARGE]}, None),
        ("Frost {}", 1.1, {}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.2}, "fire"),
        ("Venom {}", 1.1, {}, {"strength": 1.5, "attacks": [casts("stone", 3, "lob"), STRIKE]}, "poison"),
        ("Flat {}", 1.0, {"bulk": 1.9}, {"speed": 1.4, "hears": 18}, None),
    ),
}
# What doesn't suit a kind: nobody has seen a tree with a bow.
UNLIKE_IT = {
    "treant": r"archer|shaman|raider|reaper|brute|Armored|Horned", "zombie": r"archer|shaman|raider|reaper|Horned|Spined",
    "werewolf": r"archer|shaman|raider|brute|Armored|reaper", "robot": r"shaman|raider|reaper|Ember|Frost|Young|Gaunt",
    "knight": r"shaman|Spined|Young|Gaunt|Armored", "gargoyle": r"archer|shaman|raider|Armored", "demon": r"archer|Horned|Spined|Young",
    "lich": r"brute|archer|shaman|raider|Young|Armored", "yeti": r"archer|shaman|raider|reaper|Armored", "minotaur": r"Horned",
    "bat": r"Winged|Spined", "eagle": r"Winged|Spined|Horned", "griffin": r"Winged", "dragon": r"Winged|Spined|Horned", "wyvern": r"Winged|Spined",
    "bull": r"Horned", "deer": r"Horned", "ram": r"Horned", "fox": r"Spined", "hellhound": r"Spined|Ember|Frost|Shadow",
    "skeleton": r"Gaunt|Spined|brute", "crocodile": r"Spined", "worm": r"Spined", "beetle": r"Horned",
}
# Creatures for somebody who only asked for an enemy, and which answers to the question they suit.
ANY: dict[str, tuple[str, ...]] = {
    "wolf": ("close", "quick"), "sabertooth": ("close", "quick"), "bear": ("close", "heavy"), "minotaur": ("close", "heavy"),
    "ogre": ("close", "heavy"), "troll": ("heavy",), "treant": ("heavy",), "dragon": ("afar", "heavy"), "wyvern": ("quick",),
    "demon": ("afar", "heavy"), "gargoyle": ("quick",), "skeleton": ("close",), "lich": ("afar",), "knight": ("close", "heavy"),
    "robot": ("afar",), "spider": ("close", "quick"), "scorpion": ("close",), "slime": ("close",), "worm": ("heavy",),
    "sea_serpent": ("afar",), "goblin": ("quick",), "werewolf": ("close", "quick"), "griffin": ("quick",), "orc": ("close",),
}
# Which looks only some bodies can have.
ONLY = {"weapon": ("biped",), "shield": ("biped",), "armor": ("biped",), "arms": ("biped",), "cloth": ("biped",), "metal": ("biped",),
         "wings": ("beast", "biped"), "wing_size": ("beast", "biped"), "spikes": ("beast", "biped", "snake"), "legs": ("beast", "biped", "bug"),
         "horns": ("beast", "biped", "bug", "snake"), "head": ("beast", "biped", "snake"), "tail": ("beast", "biped", "bug", "snake"),
         "neck": ("beast", "snake")}
# fmt: on
