# Models

The studio's rocks (and later its props) are sculpted here at high detail, then baked down to game models. Everything is the project's own work, made with code, and given away as CC0: anyone may use a model in any game, sold or free.

| File | What it does |
|---|---|
| `rocks.py` | Sculpts each rock as a solid on a fine grid, paints it, and makes the game model |
| `noise.py` | Noise, cells and rough blocks on many points at once |
| `studio.py` | Blender steps every model goes through: light copies, picture layout, baking, collision shape |
| `glb.py` | Writes the binary glTF file |
| `catalog.py` | Checks every model and lists them in `frontend/src/viewport/models/catalog.json` |
| `look.py` | Draws models up close in daylight |

A finished model is `frontend/public/models/<group>/<name>.glb`:

- `SM_<name>_LOD0`, `_LOD1` and `_LOD2`: three levels of detail that share one material.
- `UCX_SM_<name>_01`: a simple closed shape to collide with. Unreal reads this name by itself.
- `T_<name>_BaseColor`, `_Normal` (OpenGL, green up) and `_ORM` (occlusion, roughness, metalness): 1024 pixels a side, `_ORM` 512.
- One unit is a metre, y is up, and the origin is on the ground in the middle. Rocks go on a little way below it.

## Make or change a model

Blender is only needed here. The app doesn't ship it or use it.

```bash
python3.13 -m venv .venv-art
.venv-art/bin/pip install bpy==5.3.1 numpy scipy scikit-image pillow
.venv-art/bin/python art/rocks.py granite_boulder_a --draft   # a quick look, in the temp folder
.venv-art/bin/python art/look.py look.jpg /tmp/art/granite_boulder_a.glb --turn=35,150 --columns=2
.venv-art/bin/python art/rocks.py granite_boulder_a           # the real one, a few minutes
python art/catalog.py                                         # check and list them all
```

CI runs `python art/catalog.py --check`, which needs only Python. It fails when a model breaks a rule or the list is old.
