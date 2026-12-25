## What & why

Before: a fallen trunk was a smooth, bent tube with a drawn bark pattern, and a stump was a short cylinder. Next to the sculpted rocks they looked like placeholders.

After: logs have plates of bark with deep furrows, torn or sawn ends with rings and cracks, hollow hearts and broken-off branches. Stumps spread into roots. Broken branches lie under the trees. Moss grows on their tops, as on the rocks.

`art/wood.py` grows five models as solids on a fine grid and bakes them down to game models with three levels of detail, a collision shape and base colour, normal and occlusion-roughness-metalness pictures. They lie where fallen trunks and stumps already did; the simple shapes stand in until a model has arrived. Games take the files along.

Part of #266. Still open there: ferns, and leaf pictures for bushes.

## Demo

![Before on the left, after on the right](https://raw.githubusercontent.com/SamuelPinoP/All-Floors-AI/HEAD_SHA/portfolio/progress/266-fallen-wood.jpg)

Both sides are the alpine prompt in the studio's own renderer, on a computer without a graphics card.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | RUFF |
| Backend tests | BACKEND |
| Studio build, lint and unit tests | UNIT |
| Local-only guard | GUARD |
| 3D models (`art/catalog.py --check`) | MODELS |
| Demo smoke test | SMOKE |

Not checked: speed on a graphics card, and Unreal, Unity or Godot.

## Cost and privacy

Cost: None. No new dependency. The five models are the project's own work, given away as CC0. The download grows by about 2.7 MB. Nothing leaves the PC.

## QA

1. Create a world with "an alpine valley with a pine forest" and press Play. Expect logs, stumps and branches among the trees, none on a road.
2. Walk into a log. Expect to stop. Walk over a branch. Expect to pass.
3. Export > Game, unzip and play it. Expect the same logs.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
