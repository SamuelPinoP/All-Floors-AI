# World files

A world file holds a whole world: its land, water, sky, surfaces, objects and people. **Export > World file** saves one and **Open a world file** on the home screen opens it. The format is open, so other programs can read and write it. [`backend/app/world_file.py`](../backend/app/world_file.py) is the reference reader and writer.

A `.allfloors` file is an ordinary ZIP:

| File | What it holds |
|---|---|
| `world.json` | The world, in UTF-8 JSON. The only file that must be there, with the ones it names |
| `land/heights.f32` | Heights in metres: `resolution` × `resolution` 32-bit floats, little-endian, row by row |
| `land/<cover>.u8` | How much `grass`, `rock`, `sand`, `snow` or `water` covers each of the same points, 0 to 255 |
| `surfaces/<id>.png` or `.jpg` | Pictures of surfaces, up to 4096 pixels on each side |
| `shapes/<id>.obj` | Imported shapes, as Wavefront OBJ with triangles only. They fill a box one metre wide and are scaled to the object's `size` |
| `models/<id>.glb` | Models with their own pictures, as glTF 2.0 files, unchanged. An object with the `own_model` archetype names one in `params.model`. It is scaled so that the box around it is the object's `size`. Shapes named `UCX_…` are only for collisions, and `_LOD1` and on are lighter copies. The id is `m` and the first 24 digits of the file's SHA-256 |
| `picture.jpg` | A picture of the world, optional |
| `studio.json` | What only All Floors AI needs to go on editing: the plan, the undo steps and the chat. Other programs can ignore it or leave it out |

## Space

Lengths are metres and turns are radians. `y` points up. The land is a square with its middle at `x = 0`, `z = 0`. The first height is at the lowest `x` and `z`; the next one lies further along `x`. An object's `position` is the middle of its bottom side, `size` is its width, height and depth, and `turn` rotates it round the `y` axis, from `z` towards `x`.

## world.json, version 1

```json
{
  "format": "all-floors-world",
  "version": 1,
  "name": "First Light Valley",
  "theme": "natural",
  "land": {
    "size_m": 800, "resolution": 193, "water_level_m": 12.5,
    "heights": { "file": "land/heights.f32", "decimals": 2 },
    "cover": { "grass": "land/grass.u8" },
    "surface": null
  },
  "water": { "surface": {}, "rivers": [], "features": [], "hidden": [] },
  "light": { "day": {}, "sky": {}, "wind": {} },
  "roads": [{ "id": "road_1", "width_m": 6, "points": [[0, 12, 0], [40, 12.4, 8]] }],
  "paths": [],
  "objects": [{
    "id": "bld_001", "name": "Cabin", "kind": "building",
    "position": [24.1, 13.2, -8], "size": [8, 5.5, 10], "turn": 0.6,
    "parts": {
      "shape": { "archetype": "parametric_building", "params": { "floors": 2 }, "materials": { "body": "#8a6a4a" } },
      "surface": { "surface": "s1f0c" },
      "look": { "color": "#8a6a4a", "accent": "#5a4634", "emissive": 0.2 }
    }
  }],
  "surfaces": { "s1f0c": { "base_color": "#ffffff", "roughness": 0.8, "pictures": { "base_color": "surfaces/9ab1.png" } } },
  "shapes": {},
  "sounds": []
}
```

- **Needed:** `format`, `version`, `name` and `land` with its size, resolution and heights. Everything else has a sensible default.
- **`decimals`** says how far to round the heights, so that they come back exactly as they were saved.
- **An object is a set of parts.** `shape` says what it is: a recipe the studio builds, or `mesh` for an imported shape. `surface` is what it's made of, `roof` what a building's roof is covered with when someone chose it, `look` its colours and glow, `plant` its species and growth. Anything an object gains later is a part with a name of its own, such as `person`.
- **What an object does when the world is played** is in up to seven more parts. `motion`: how it moves (`way` is `slide`, `swing` or `spin`; `by`, `angle`, `hinge`, `seconds`, `always`, `wait`). `light`: a lamp (`color`, `reach`, `power`, `on`). `item`: something to pick up (`name`, `worth`). `body`: it falls and can be pushed (`weight` in kilograms, `bounce` from 0 to 0.95, `shape` as `box`, `ball` or `barrel`); an object has `motion` or `body`, not both. `sound`: a sound that goes on where it stands (`name`, `reach` in metres, `volume`, `on`). `foe`: an enemy (`health`, `speed` in metres a second, `strength` of a blow against the player's 100, `notice`: metres from which it sees somebody, 0 for a blind one; `hears`: metres from which it hears somebody walk; `moves`: `walk`, `float`, `fly` or `crawl`; `attacks`: up to four of `{ "how": "strike", "charge", "throw" or "cast" }`, the one it likes best first, where `throw` may have `"thrown": "arrow"` instead of a stone, and `cast` may have `element` (`ice`, `fire` or `lightning`), `moves` and `count` as a spell has, and a `color`; `keeps`: metres it likes to stay away, where it circles; `weak` and `tough`: lists of elements that hurt it twice as much, or hardly). Anything can be one but trees, buildings, walls and bridges. `rules`: a list of `{ "when": …, "do": [{ "act": … }] }`. [`parts.py`](../backend/app/services/parts.py) lists every value. They are data, never code. Unknown fields inside these seven are left out.
- **`music`** names the piece that plays (`{ "piece": "morning", "volume": 1 }`), and **`sound`** what was made louder, softer, higher or deeper: `{ "steps": { "volume": 0.5, "pitch": 1 } }`, for a kind of sounds or a single one. 1 is how it came. A name that this studio doesn't know changes nothing. `takes` in a sound, and `take` in the music, are recordings that somebody brought: `{ "file": "s….wav", "start": 0.2, "end": 1.1, "fade_in": 0, "fade_out": 0.1 }` in seconds. `heard` in a take says which recording of a sound it stands in for, such as `door-open`; without it, it's all of them.
- **`swimming`** says how people swim in this world: `{ "speed": 1, "depth": 100, "breath": 45 }`, which are times the usual speed, how many metres they dive (100 is down to the bottom) and seconds under water. A world without it has just these.
- **`sound_versions`** lists the versions of a sound or of the `music`, the first one and what came back better from another program: `{ "id", "name", "program", "made", "made_from", "takes", "volume", "pitch" }`, and `piece` for a piece of the studio's own music. The one that is heard is the one whose `takes` or `piece` are in `sound` or `music`.
- **`sounds`** lists those files: `{ "file": "sounds/s….wav", "name", "seconds", "license", "source", "made_by" }`. They lie in the folder `sounds`, named after the SHA-256 of their content.
- An object's `parts` say what it does in Play. A person can have `"ally": { "stays": "follow" or "guard", "health", "strength" }`: they come along or stay near where they stand, go for enemies within 12 metres, and get up again some seconds after they went down.
- **`spells`** is a list of what the player can cast: `{ "id", "name", "key", "element": "ice", "fire", "lightning", "stone", "dark", "mist", "ghost" or "thing", "way": "throw" or "fall", "aim": "enemy" or "look", "count", "damage", "reach", "cooldown" }`. A dark one or one of mist fills a space instead of throwing something, and one of ice, fire or lightning does when it has a `"field": { "outline", "long", "wide", "high" in metres, "darkness" from 0 to 1, "stays" in seconds, "blinds", "at" }`. `"outline"` is `"wall"`, `"ring"`, `"dome"`, `"cone"` or `"path"` (where the player walks), and a line ahead without one. A ring and a dome are as `"long"` as they are across, a wall, a ring and a path as thick as they are `"wide"`, and a cone is that wide at its far end. `"at"` is `"aim"` for a wall, a ring or a dome that stands where the spell is aimed, and not around the player. Its `"damage"` is health each second. Dark glass has a `"form"` when it isn't one straight wall: `"shards"`, `"rising"` or `"hall"`. A ghost is a ship, `"tall"` metres from its keel to the top of its mast, `"speed"` metres a second and `"color"`, what it glows in. A thing is any model, given as `"thing": { "label", "body", "size", "made", "goes", "shown" }`: `"body"` is a copy of how an object looks, by the names that objects have here (`kind`, `prop_kind`, `color`, `accent`, `asset` and so on), `"size"` its metres from side to side, up and deep, and `"made"` the size it was modelled in, when that is another one. `"goes"` is `"throw"`, `"fall"`, `"rise"` or `"drive"`, and `"shown"` what it's made of: `"itself"`, `"ghost"`, `"ice"`, `"fire"` or `"stone"`. A model that somebody brought is in `models/`, as for an object. What is thrown or falls may have a `"moves"` for how it gets there: `"stream"` one after the other, `"drill"` around one line, `"lob"` in a high arc, `"swarm"` in wide curves, `"around"` from all around the enemy, `"rise"` out of the ground, `"row"` side by side. Without one it fans out, or rains down all over the enemy. A spell that looks or sounds unlike its kind has a `"look": { "color", "bright", "size", "speed", "trail", "light", "loud", "pitch" }`: a color for its light or `null`, and shares of what its kind has, so 1 is as usual. [`spells.py`](../backend/app/services/spells.py) says how far each may go. A spell this studio doesn't know is left out.
  - **`more`** is what comes with the same press, up to three parts. A part has the values of a spell that belong to one kind: `{ "element", "way", "moves", "count", "damage", "field", "tall", "speed", "color", "look", "does", "after" }`. `after` is how many seconds after the press it begins. The name, the key, the aim, the reach and the wait are the whole spell's, so a part has none of them.
  - **`does`** says what a part does, instead of what its kind does by itself: up to six effects, `{ "what", "whom", "much", "lasts" }`. A spell without `does` works as every spell did before there were effects.
    - `what`: `damage`, `burn`, `slow`, `freeze`, `stop` (it can't move, even in the middle of a blow), `blind`, `push`, `pull`, `sleep`, `heal`, `shield` (holds back the next harm), `summon` (somebody comes to the player's side) or `jump` (the player goes where it lands).
    - `whom`: `enemies`, `allies`, `you` or `everyone`. You can be harmed, pushed, healed and shielded, and only you can call somebody or jump. A shield is never for enemies. Allies are people with an `ally` part, within 25 metres of you.
    - `much`: health for `damage`, `heal` and `shield`, health a second for `burn`, metres a second for `push` and `pull`, a share from 0 to 1 for `slow`, the health of whoever is called, and the most metres of a jump. The others don't use it.
    - `lasts`: seconds for `burn`, `freeze`, `stop`, `blind`, `sleep`, `shield` and `summon`. 0 is as long as usual.
    - `helper`, only for `summon`: `{ "label", "look", "color", "size", "count", "strength", "speed", "moves", "voice", "fights" }`. `look` has the `kind` of a creature, or `golem` or `wraith`, what was chosen about it, and the colors `belly`, `marks` and `iris`. `count` is 1 to 4, `strength` what a blow takes, and `fights` is `close`, `arrows`, `ice`, `fire`, `lightning` or `stone`. Somebody comes once with each cast, however many pieces land, and dark glass calls nobody.
    - An effect works each time a shard, ball, bolt or ship lands. In a field it works on whoever stands inside, and `damage`, `heal` and `push` give that much every second.
- **Unknown fields and parts are kept**, not dropped, when a file is opened and saved again.
- **`light.day`** is the light of the whole scene; **`light.sky`** is a sky somebody set up by hand, with its hour, clouds, rain and changes over time.

## A master with floors

A world that others lie in ([how that works](ARCHITECTURE.md#a-master-and-its-floors)) is whole in its own `world.json`, joined as it looks in the studio, so a program that knows nothing of floors shows all of it. Its `more.floors` lists where each floor lies. For the studio to go on working on them, the file also holds:

| File | What it holds |
|---|---|
| `floors/<n>.allfloors` | Each floor as a world file of its own, with its own undo steps and chat |
| `versions/<n>.allfloors` | How a floor looked when it was brought in, when it has changed since, or an undo step needs it |

`studio.json` says in `family` which floor lies where and which version is which. Opening the file makes one project for the master and one for each floor. When a part of this is missing or left out, the master opens as a single world.

## Versions

- A reader refuses a file whose `version` is higher than it knows, and says to update.
- An older version is brought up to date step by step while it's opened (`UPGRADES` in `world_file.py`). The file itself isn't changed. `backend/tests/test_world_file.py` saves and opens every sample world since the first milestone.
- The project files of 0.5 and before (`.p2w.json`) open too.
- A change that an older reader would get wrong raises the version. A new optional field or part doesn't.

## Limits

A file is read in memory and never unpacked to the disk. Up to 200 MB zipped and 600 MB unpacked, 6,000 objects, and land up to 1,025 points a side. Whatever is outside the limits, or not a number, is refused with a message that says where it is.

## Copies of your worlds

When a new version of the studio changes how worlds are saved, its first start copies all of them to `backups` in the data folder before it touches them.
