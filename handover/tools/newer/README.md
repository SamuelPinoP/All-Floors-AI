# Newer tools (Jan 1, 2027)

They go into a folder of your own outside the repository, `$LAB`. Set `LAB` and `REPO` (your clone) first. Read a script before you run it: each was written for one machine, and its paths were only changed to these two names.

**Pictures without a graphics card.** Copy `../` and this folder into `$LAB/render`, run `npm i gl@10.0.0-rc.3 @napi-rs/canvas pngjs` there, and put the JSON files into `$LAB/render/previews` (`specs-stone.json` as `stone.json`, `specs-effects.json` as `touch.json`, `scene-spell.json` as `spell.json`).
- `bundle.sh <repo> <out.cjs>` packs the real `SceneView.ts` for Node. Bundle again after every change.
- `spells.sh <spec>_<seconds> ...` casts a spell of `previews/stone.json` in a world and draws that moment. `THIRD=1` shows the player from behind, `DIM=800x500` is the size, `D=6` how far the enemy stands. About three minutes each.
- `practice.mjs` draws the practice ground of the Spells panel, in about ten seconds. Change the three paths in `practice.entry.ts` to your clone first.
- `cams.sh <bundle> <name> scene:x_z_h_tx_tz_th:WxH:hour ...` puts free cameras into a world.
- `soil.sh <name> <layer_metresShown_tileMetres,...>` draws a ground surface from above in low light.
- `sheet.py <out> <columns> <files...>` puts pictures side by side.
- `Q=medium` is right for nearly everything, `high` is very slow here. None of this says anything about speed on a real card.

**Pull requests.** `auto.sh <seconds>` works through `$LAB/queue`, lines of `branch without feature/|title|file with the text` with the texts in `$LAB/pr/`. It joins `main`, opens, waits for the checks, and merges when they pass and `main` is green. It knows nothing of a second session: while two work here, look for another merge yourself first, or don't use it. `mergeif.sh <number> feature/<branch>` merges one, `fails.sh <run id>` shows what failed, `comment.sh <ticket> <text>` comments.
