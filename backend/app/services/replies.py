"""One plain sentence about what an edit did, for the conversation in the studio."""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from app.services.enemy_words import foe_in_words
from app.services.music import said as music_said
from app.services.sound_mix import said as sound_said
from app.services.swimming import said as swimming_said

TRY = "\"Add three streetlights\" or \"Set lighting to dusk\""

_TIMES = {"dawn": "dawn", "day": "daytime", "dusk": "dusk", "night": "night"}
_WEATHER = {
    "clear": "The sky is clear now", "rain": "It's raining now", "overcast": "The sky is overcast now",
    "foggy": "It's foggy now", "storm": "A storm is raging now", "snow": "It's snowing now",
}
_PLURALS = {"tree": "trees", "building": "buildings", "vehicle": "vehicles", "person": "people", "prop": "things"}


def _listed(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def plural(name: str) -> str:
    if name.endswith("s"):
        return name
    for ending, many in (
        (r"(?<=wol|hie|cal|lea|hal|she|kni)fe?", "ves"), (r"(?<!sha)(?<!hu)(?<!ger)man", "men"),
        (r"(?<=[^aeiou])y", "ies"),
    ):
        if found := re.search(rf"{ending}$", name):
            return name[:found.start()] + many
    return name + ("es" if name.endswith(("ch", "sh", "x")) else "s")


def _new_one(label: str) -> str:
    """ "a modern building" for "Modern building". A name of its own, like "Tower 1", stays as it is."""
    if not re.fullmatch(r"[A-Z][a-z]+(?: [a-z]+)*", label):
        return label
    return f"{'an' if label[0] in 'AEIOU' else 'a'} {label[0].lower()}{label[1:]}"


def _named(objects: list[dict[str, Any]]) -> str:
    """Names for a few things, a count for many: "Tower 1 and Tower 2", or "12 trees"."""
    if not objects:
        return "nothing"
    if len(objects) == 1:
        return str(objects[0].get("label") or "it")
    names = [re.sub(r"\s*\d+$", "", str(obj.get("label") or "")).strip() for obj in objects]
    if len(set(names)) == 1 and names[0]:
        name = names[0]
        return f"{len(objects)} {plural(name[0].lower() + name[1:])}"
    if len(objects) <= 3:
        return _listed([str(obj.get("label")) for obj in objects])
    kinds = Counter(str(obj.get("kind")) for obj in objects)
    kind = next(iter(kinds)) if len(kinds) == 1 else ""
    return f"{len(objects)} {_PLURALS.get(kind, 'things')}"


def _metres(value: float) -> str:
    return f"{value:.1f}".rstrip("0").rstrip(".") + " m"


def _updated(change: dict[str, Any], label: str, obj: dict[str, Any]) -> str:
    values = {key for key, value in (change.get("values") or {}).items() if value is not None}
    if values & {"material", "clear_material"}:
        return f"gave {label} a new {'roof' if change['values'].get('material_on') == 'roof' else 'surface'}"
    if values == {"color"}:
        return f"changed the color of {label}"
    if values <= {"position", "rotation_y"} and values:
        return f"moved {label}" if "position" in values else f"turned {label}"
    if values and values <= {"height", "floors", "size", "footprint"} and obj.get("size"):
        width, height, depth = obj["size"]
        size = f"{_metres(height)} tall" if values <= {"height", "floors"} else (
            f"{_metres(width)} wide, {_metres(height)} tall and {_metres(depth)} deep")
        return f"made {label} {size}"
    if "creature" in values:
        kind = change["values"]["creature"].get("kind")
        name = str(obj.get("label"))
        if kind:
            return f"turned it into {_new_one(name)}" if label == name else f"turned them into {plural(name.lower())}"
        return f"changed how {label} look{'s' if label == name else ''}"
    if values == {"label"}:
        return f"renamed it to {label}"
    return f"changed {label}"


def _does(behaviour: str | None, name: str) -> str:
    return {
        "none": f"made {name} stand still again", "door": f"made {name} open when you come near",
        "lift": f"made {name} go up when you step on it", "moving": f"made {name} move back and forth",
        "spins": f"made {name} spin", "pick_up": f"made {name} something to pick up",
        "lamp": f"made {name} light up when you come near", "speaks": f"gave {name} something to say",
        "button": f"made {name} a button", "finish": f"made {name} the finish",
        "danger": f"made {name} dangerous to touch", "enemy": f"made {name} an enemy",
        "loose": f"gave {name} weight, so it falls and can be pushed",
        "sounds": f"gave {name} a sound",
    }.get(behaviour or "", f"changed what {name} does in Play")


def _brought(change: dict[str, Any], names: dict[Any, dict[str, Any]]) -> str:
    """What bringing a map into the master did."""
    name = change["name"]
    if change.get("first"):
        count = change["things"]
        return f"{name} is in the master now, with {count} {'thing' if count == 1 else 'things'}"
    if change.get("anew"):
        return f"{name} was made anew, so its new world took the place of the old one"
    news = [f"{change[key]} {word}" for key, word in (("added", "new"), ("changed", "changed"), ("removed", "gone"))
            if change.get(key)]
    if change.get("land"):
        news.append("new ground")
    text = f"{name} is up to date in the master" + (f": {_listed(news)}" if news else "")
    if change.get("moved"):
        text += ". It moved to its new place"
    kept = [names[item] for item in change.get("kept") or [] if item in names]
    if kept:
        text += f". {_named(kept)} {'keeps' if len(kept) == 1 else 'keep'} what you changed here"
    return text


# When a request, the world and the answer don't fit into what the local AI can hold at once.
TOO_MUCH = ("That was more than the local AI can take in at once, so nothing changed. "
            "Ask for one thing at a time, or select what you mean first.")


def nothing_changed(engine: dict[str, Any]) -> str:
    """What to say, and what to try, when a message led to no change."""
    if engine.get("attempts"):
        return f"I couldn't turn that into a change, so nothing changed. Try one thing at a time, like {TRY}."
    return f"Nothing changed. While the local AI is off I only know simple changes, like {TRY}."


def describe(
    changes: list[dict[str, Any]], before: list[dict[str, Any]], after: list[dict[str, Any]]
) -> tuple[str, list[dict[str, Any]]]:
    """Say what changed, and which words stand for which objects.

    `before` and `after` are the world's objects around the edit.
    """
    old = {obj.get("id"): obj for obj in before}
    new = {obj.get("id"): obj for obj in after}
    parts: list[str] = []
    sentences: list[str] = []
    links: list[dict[str, Any]] = []

    def linked(objects: list[dict[str, Any]], text: str = "") -> str:
        links.append({"text": text or _named(objects), "object_ids": [obj["id"] for obj in objects]})
        return links[-1]["text"]

    added = [new[change["object_id"]] for change in changes
             if change.get("type") in {"add_object", "add_asset_instance", "duplicate_object"}
             and change.get("object_id") in new]
    added += [new[item] for change in changes if change.get("type") == "scatter_foliage"
              for item in change.get("object_ids") or [] if item in new]
    if added:
        made = len(added) == 1 and any(change.get("type") == "add_object" for change in changes)
        parts.append(f"added {linked(added, _new_one(str(added[0].get('label') or '')) if made else '')}")
    moved = [new[change["object_id"]] for change in changes
             if change.get("type") == "move_object" and change.get("object_id") in new]
    if moved:
        parts.append(f"moved {linked(moved)}")
    updates = [change for change in changes if change.get("type") == "update_object" and change.get("object_id") in new]
    same = {(new[change["object_id"]].get("label"), str(change.get("values"))) for change in updates}
    if len(updates) > 1 and len(same) == 1:
        several = [new[change["object_id"]] for change in updates]
        parts.append(_updated(updates[0], linked(several), several[0]))
    elif len(updates) > 3:
        parts.append(f"changed {linked([new[change['object_id']] for change in updates])}")
    else:
        parts += [_updated(change, linked([new[change["object_id"]]]), new[change["object_id"]])
                  for change in updates]
    for change in changes:
        if change.get("type") == "set_parts" and any(item in new for item in change["object_ids"]):
            name = linked([new[item] for item in change["object_ids"] if item in new])
            (now, foe), (before, was) = (next((
                tuple((where[item].get("parts") or {}).get(part) for part in ("ally", "foe"))
                for item in change["object_ids"] if item in where), (None, None)) for where in (new, old))
            ally = now if now != before else None
            if foe and foe != was:
                several = len(change["object_ids"]) > 1
                it, does = "each of them" if several else "it", foe_in_words(foe)
                how = f"changed how {name} fight{'' if several else 's'}" if was else f"made {name} an enemy"
                parts.append(f"{how}: {it} {does}")
            elif was and not foe and not change.get("behaviour"):
                parts.append(f"made {name} leave you alone")
            elif ally and not change.get("behaviour"):
                stays = "guard their place" if ally.get("stays") == "guard" else "follow you"
                parts.append(f"put {name} at your side, to {stays} and fight")
            elif before and not now and not change.get("behaviour"):
                parts.append(f"took {name} out of the fight")
            else:
                parts.append(_does(change.get("behaviour"), name))
    removed = [old[item] for change in changes if change.get("type") in {"delete_objects", "erase_foliage"}
               for item in change.get("object_ids") or [] if item in old]
    if removed:
        parts.append(f"removed {_named(removed)}")

    for change in changes:
        kind, values = change.get("type"), change.get("values") or change
        if kind == "set_lighting":
            if values.get("time_of_day"):
                sentences.append(f"It's {_TIMES.get(values['time_of_day'], values['time_of_day'])} now")
            if values.get("weather"):
                sentences.append(_WEATHER.get(values["weather"], "The weather changed"))
            if values.get("fog") is not None:
                sentences.append("The fog is thicker now" if values["fog"] > 0.4 else "The fog is thinner now")
            if values.get("neon") is not None:
                sentences.append("The neon lights are on" if values["neon"] else "The neon lights are off")
        elif kind == "set_terrain":
            parts.append("reshaped the land")
        elif kind == "bring_floor":
            sentences.append(_brought(change, new))
        elif kind == "take_out_floor":
            sentences.append(f"{change['name']} is out of the master, and the land that was there is back")
        elif kind == "group_objects":
            parts.append("grouped them" if change.get("label") != "Ungrouped" else "ungrouped them")
        elif kind == "set_ocean":
            parts.append("changed the sea" if change.get("ocean") else "took the ocean away")
        elif kind in {"upsert_water", "remove_water"}:
            parts.append("changed the water")
        elif kind == "set_views":
            parts.append("kept a view" if change.get("added") else "changed the views")
        elif kind in {"set_atmosphere", "apply_atmosphere_preset"}:
            parts.append("changed the sky")
        elif kind == "set_spell":
            spell = change["spell"]
            sentences.append(f"Press Play, then {spell['key'].upper()}, to cast {spell['name']}")
        elif kind == "remove_spell":
            parts.append(f"removed {change['spell']['name']}")
        elif kind == "set_music":
            parts.append(music_said(change.get("piece")))
        elif kind in {"add_sound_file", "remove_sound_file"}:
            parts.append("added a sound file" if kind == "add_sound_file" else "removed a sound file")
        elif kind in {"add_sound_version", "use_sound_version", "remove_sound_version"}:
            parts.append("took a version away" if kind == "remove_sound_version" else "changed which version is heard")
        elif kind == "set_sound":
            parts.append(sound_said(change))
        elif kind == "set_swimming":
            parts.append(swimming_said(change))
        elif kind == "set_wind":
            parts.append("changed the wind")
        elif kind == "set_terrain_material":
            parts.append("changed the ground")
        elif kind == "set_grass":
            parts.append("changed the grass" if change.get("everywhere") else "changed the grass there")

    if parts:
        text = _listed(list(dict.fromkeys(parts)))
        sentences.insert(0, text[0].upper() + text[1:])
    return ". ".join(sentences) + "." if sentences else "", links


def links_in(reply: str, changes: list[dict[str, Any]], after: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Which words of a reply stand for which people that it changed or added."""
    changed = {change.get("object_id") for change in changes}
    links: list[dict[str, Any]] = []
    for obj in after:
        if obj.get("id") not in changed:
            continue
        said = next((name for name in (str(obj.get("label")), str(obj.get("label")).lower(),
                                         str(obj.get("detail") or "").lower())
                     if name and re.search(rf"\b{re.escape(name)}\b", reply)), None)
        if said and all(link["text"] != said for link in links):
            links.append({"text": said, "object_ids": [obj["id"]]})
    return links
