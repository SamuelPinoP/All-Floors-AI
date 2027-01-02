# Models, Runtime and License Verification

## Windows desktop host

The owner conditionally approved Microsoft WebView2 in [#104](https://github.com/SamuelPinoP/All-Floors-AI/issues/104).
The [Microsoft.Web.WebView2 1.0.4402.50 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50)
is a 9.38 MB development download. Its [license](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50/License)
permits redistribution with copyright and license notices. There is no API fee
or per-user VRAM reservation. The [Evergreen runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)
is normally included with Windows 11. Runtime distribution has separate terms.
Microsoft documents [required diagnostic data](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/data-privacy);
the app must provide the applicable end-user notices. The studio window's
menu shows the Microsoft Defender SmartScreen disclosure and privacy links, and
setup installs them in `licenses/webview2`. Local inference and project files remain on the PC.

## Windows installer build tools

The installer uses the Windows-provided .NET Framework 4 C# compiler and
Windows Forms and drawing components. They are Windows components governed by
the Windows license. The compiler is used on the build machine and is not
included in the installer. The installer uses the .NET Framework provided by
Windows 11. The tower artwork is original to this repository.

## Portable Windows runtime

The owner approved the [CPython 3.14.11 Windows x64 embeddable package](https://www.python.org/downloads/release/python-31411/) in [#76](https://github.com/SamuelPinoP/All-Floors-AI/issues/76#issuecomment-7853822990). It uses the PSF license, downloads as a 12.1 MB archive, and uses no VRAM. The portable build includes the Python license and the installed packages' notices.

**Verified:** 2026-12-11
**Scope:** the models and runtime used by Milestones 0 and 1.

## 1. Integrated components

| Component | Version / file | License | Source | Commercial use |
|---|---|---|---|---|
| Qwen3-VL-8B-Instruct weights | `Qwen3VL-8B-Instruct-Q4_K_M.gguf` | **Apache-2.0** | [Model card](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct) · [GGUF repo](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF) | Permitted by Apache-2.0; keep notices |
| Qwen3-VL vision projector | `mmproj-Qwen3VL-8B-Instruct-F16.gguf` | **Apache-2.0** (same release) | [GGUF repo](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF) | Permitted; used for photos and sketches on the home screen |
| llama.cpp runtime | `b13171`, Windows CUDA 12.4 x64 | **MIT** | [Repository](https://github.com/ggml-org/llama.cpp) · [LICENSE](https://github.com/ggml-org/llama.cpp/blob/master/LICENSE) | Permitted; keep copyright notice |
| CUDA runtime DLLs | bundled `cudart` release asset | NVIDIA CUDA Toolkit license | [llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases) | Downloaded, not redistributed by this repository; review NVIDIA terms for redistribution |

### Objects from pictures and words (optional)

Nothing here comes with the app. Someone who wants it presses **Download** in the Add panel, and the studio fetches each file from its makers' own page, checks its checksum and keeps it in `.runtime/object-maker`. `backend/app/maker/setup.py` names every version and checksum. The owner's rule for the choice (#195): it must run on a PC with an 8 GB graphics card and Windows, and its license must allow games that are sold.

| Component | Version / file | License | Download | Commercial use |
|---|---|---|---|---|
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI), the program that runs the models | `v0.49.0`, Windows portable for NVIDIA | **GPL-3.0** | 2 GB | It runs as a program of its own and is not part of the app. What it makes is not covered by its license |
| [Pixal3D](https://github.com/TencentARC/Pixal3D), which makes the object | [`pixal3d_int8_convrot`](https://huggingface.co/Comfy-Org/Pixal3D) | **MIT** | 5.6 GB | Permitted |
| [TRELLIS.2](https://huggingface.co/microsoft/TRELLIS.2-4B)'s two decoders, which it uses | `trellis_2_shape_vae_bf16`, `trellis_2_texture_vae_bf16` | **MIT** | 2.1 GB | Permitted |
| DINOv3 ViT-L/16, how it sees the picture, with the NAF upsampler | `dino_v3_L_naf_fp32` | [**DINOv3 License**](https://ai.meta.com/resources/models-and-libraries/dinov3-license/); NAF **Apache-2.0** | 1.2 GB | Permitted, but not for military purposes. Whoever passes the file on must pass on the license and say "Built with DINOv3" |
| [MoGe-2](https://huggingface.co/Comfy-Org/MoGe), how the camera stood | `moge_2_vitl_normal_fp16` | **MIT** | 0.7 GB | Permitted |
| [BiRefNet](https://huggingface.co/Comfy-Org/BiRefNet), what is thing and what is background | `birefnet` | **MIT** | 0.4 GB | Permitted |
| [Z-Image-Turbo](https://huggingface.co/Comfy-Org/z_image_turbo), which draws the picture when someone starts from words | `z_image_turbo_int8_convrot`, `qwen_3_4b_fp8_mixed`, `ae` | **Apache-2.0** | 12.2 GB more | Permitted |

ComfyUI makes the mesh, its UVs and its pictures with its own code, so NVIDIA's nvdiffrast and nvdiffrec, which are only free for research, are not needed.

**What is not proven:** nobody has made an object with this on the owner's PC yet. CI starts ComfyUI on Windows and checks that it accepts every step, without a graphics card and without the models. Others report 8 GB cards working with [these](https://github.com/aigengame/BYORig/issues/48) or [closely related](https://acuanticopower.com/en/trellis-2-8gb-3d-models-locally-rtx-2080-super/) models at the detail the studio asks for, in a few minutes for each object.

### Development and test tools

These never run inside the app and aren't needed to use it. They test it and capture its screenshots.

| Tool | Version | License | Download | Used by |
|---|---|---|---|---|
| [Playwright for Python](https://github.com/microsoft/playwright-python) | pinned in `backend/requirements-e2e.txt` | **Apache-2.0** | 43 MB wheel from PyPI | `scripts/e2e_test.py`, `scripts/capture_look.py` and the older capture scripts |
| Chromium headless shell | the build that Playwright version names | **BSD-3-Clause** (Chromium) | About 300 MB on disk, from Playwright's CDN, by `python -m playwright install chromium --only-shell` | The same scripts; it renders WebGL in software, so it uses no VRAM |
| [Blender as a Python module](https://pypi.org/project/bpy/) | 5.3.1 | **GPL-3.0-or-later** (what it makes is yours) | About 400 MB, from PyPI | `art/`: sculpting and baking the 3D models. Only when a model is made or changed |
| [NumPy](https://github.com/numpy/numpy), [SciPy](https://github.com/scipy/scipy), [scikit-image](https://github.com/scikit-image/scikit-image), [Pillow](https://github.com/python-pillow/Pillow) | any recent | **BSD-3-Clause**; Pillow **MIT-CMU** | About 120 MB together, from PyPI | The same scripts |

### 3D models

| Models | Where from | License |
|---|---|---|
| `frontend/public/models/rocks` | Made for this project with `art/rocks.py` | **CC0-1.0**: anyone may use them in any game, sold or free |
| `frontend/public/models/props` | Made for this project with `art/props.py` | **CC0-1.0**, the same |

The Qwen3-VL model card and repository both state `License: apache-2.0`. The llama.cpp repository and LICENSE file state MIT. These were checked against the official sources above, not assumed from "free to download".

## 2. Hardware fit

Test machine: Windows 11, NVIDIA RTX 4070 Laptop, 8 GB VRAM, 32 GB RAM.

| Measurement | Value |
|---|---|
| Model file | 5.03 GB (4.7 GiB) |
| Vision projector | 1.16 GB (1.1 GiB) |
| Context | 8192 tokens |
| GPU layers | 99 (all) |
| Measured VRAM while loaded | 6.4–6.5 GB / 8.0 GB |
| Measured load time | 3.77–4.06 s |
| VRAM after unload | 0.0 GB |
| Inference speed | 39.1–45.1 output tokens/s |

The vision projector is loaded only when someone gives the studio a picture: the model starts again with `--mmproj` and `--no-mmproj-offload`, so the projector stays in the PC's memory and doesn't compete for the 8 GB of VRAM. How long it takes on the owner's PC, and how well it describes pictures, hasn't been measured yet.

## 3. File hashes

SHA-256 of the downloaded files:

```
67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2  Qwen3VL-8B-Instruct-Q4_K_M.gguf
ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38  mmproj-Qwen3VL-8B-Instruct-F16.gguf
```

These hashes match the [pinned Hugging Face file metadata](https://huggingface.co/api/models/Qwen/Qwen3-VL-8B-Instruct-GGUF?blobs=true) and identify the files used for the measurements and screenshots. The desktop setup also uses the published asset digests from the [pinned llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b13171).

## 4. Setup

The studio offers the optional local AI download after the first world, on a PC with an 8 GB NVIDIA card. The download runs in the background with its progress on a card, can be paused, keeps partial files for resuming, and checks completed files before installation. Allow about 10 GB of free disk space. **Not now** puts the card away; the window's menu (**Local AI**) opens it again. The model loads with the next world.

`setup.ps1` offers to download the model (`powershell -ExecutionPolicy Bypass -File setup.ps1 -Model` downloads it without asking). It runs this script with Git Bash, which you can also run yourself:

```bash
bash scripts/setup-local-model.sh
```

The script:

1. Downloads `llama-b13171-bin-win-cuda-12.4-x64.zip` and the matching `cudart` archive from the official `ggml-org/llama.cpp` release.
2. Extracts them into `.runtime/llama/`.
3. Downloads the Q4_K_M model and F16 projector from `Qwen/Qwen3-VL-8B-Instruct-GGUF`.
4. Leaves everything inside `.runtime/`, which is gitignored.

No administrator rights are required. Nothing is installed system-wide.

## 5. Runtime behavior

- The backend starts `llama-server` with `-m`, `-c 8192`, `-ngl 99`, `--parallel 1`, `--host 127.0.0.1`, `--port 8080`, `--jinja`.
- The server is stopped when the user clicks **Unload** or when the backend shuts down.
- An external server already listening on port 8080 is reused and is **not** killed.
- Inference is serialized with a lock; one request at a time.
- The model returns JSON via `response_format: json_object`. If the runtime rejects that field, the request is retried without it; the prompt still enforces JSON.

## 6. License compliance notes

- The application code is MIT. The model weights and llama.cpp keep their own licenses.
- Model files are not committed to this repository. The setup script downloads them from the official sources.
- Apache-2.0 permits commercial use, modification and redistribution, with the license, copyright notices and NOTICE requirements. If you redistribute a quantized model, include the upstream license and state changes.
- MIT requires the copyright and permission notice in copies or substantial portions of the runtime.
- The CUDA runtime is redistributed by the llama.cpp release, not by All Floors AI. If you package the application for distribution, review the NVIDIA CUDA Toolkit redistribution terms.
- This document is an engineering record, not legal advice.

## 7. Not integrated yet

These are candidates for later milestones. They are **not** dependencies today, and their licenses must be verified before integration:

| Candidate | Milestone | Status |
|---|---|---|
| SAM 2 (segmentation) | M9 | Candidate; verify code and weight licenses |
| Depth Anything V2 Small | M9 | Candidate; verify code and weight licenses |
| A smaller Qwen3-VL variant | Fallback | Candidate; the current manager supports one model at a time |

No candidate is presented as integrated or verified.

## 8. Reproducibility caveat

The model seed is fixed, but token sampling and runtime versions can change output. The validated blueprint, not the raw text, is the reproducibility boundary. The deterministic engines produce the same preview from the same blueprint and seed.

## Free libraries

Libraries that run inside the studio and the games made in it, beside React and three.js. The owner allowed free open-source libraries on December 25, 2026, when their license lets a game be sold and closed.

| Library | Version | License | Size | Used for |
|---|---|---|---|---|
| [`@dimforge/rapier3d-deterministic-compat`](https://www.npmjs.com/package/@dimforge/rapier3d-deterministic-compat) | `0.21.0` | **Apache-2.0** | 4.4 MB, 1.7 MB compressed. Loaded only for a world in which something can fall | Falling, rolling, stacking and pushing in Play |

To take it out: remove the package, `frontend/src/engine/physics.ts`, `rapier.ts`, `frontend/vite.physics.config.js` and the `body` part.

## Free art

Art that ships with the studio and with the games made in it. Only public-domain (CC0) work from well-known sources goes in, and each source is one line here. The owner allowed CC0 art and free open-source libraries on December 25, 2026.

| What | Files | From | License | Size |
|---|---|---|---|---|
| Bodies, faces, skin, eyes, hair, clothes and shoes of people | `frontend/public/people` ([its notice](../frontend/public/people/LICENSE.txt)) | [MakeHuman](http://www.makehumancommunity.org), by Data Collection AB, Joel Palmius and Jonas Hauquier, and the community packs suits01, dress01 and hair01, by Margaret Toigo, Elvaerwyn, culturalibre, RehmanPolanski, aethelraed, wdg and mindfront. Taken from the npm package [`ara3d-data` 1.4.0](https://www.npmjs.com/package/ara3d-data/v/1.4.0) | **CC0-1.0** ([MakeHuman's statement](https://static.makehumancommunity.org/about/license.html)) | 28 MB |
| Steps, landings, knocks, wood, metal, latches, coins, doors, a bell, a motor's chain, ice, fire, lightning, rocks and golems | `frontend/public/sounds` ([its notice](../frontend/public/sounds/LICENSE.txt)) | "Impact Sounds" and "RPG Audio" by [Kenney](https://kenney.nl), taken from the npm package [`game-sound-effects` 0.2.6](https://www.npmjs.com/package/game-sound-effects/v/0.2.6) | **CC0-1.0** ([Impact Sounds](https://kenney.nl/assets/impact-sounds), [RPG Audio](https://kenney.nl/assets/rpg-audio)) | 9.5 MB, all sounds together without the music |
| What animals and monsters sound like when they see somebody, strike and fall, and an arrow | the same folder, `beast`, `hiss`, `dead`, `slime`, `metal`, `wood` and `bird` with `-call`, `-bite` and `-fall`, and `arrow` | Recordings that authors on [OpenGameArt](https://opengameart.org) and [Freesound](https://freesound.org) gave away, together with Kenney's, taken from the same package `game-sound-effects` 0.2.6, which names no author for each file and says that all of them are CC0 | **CC0-1.0**, as the package says | above |
| Steps in snow and sand, a creek, gravel (also in leaves) | the same folder | Ryding ([94337](https://freesound.org/s/94337/)), worthahep88 ([319224](https://freesound.org/s/319224/)), lolamadeus ([179341](https://freesound.org/s/179341/)) and Yuval ([197023](https://freesound.org/s/197023/)) on Freesound, as cut for [Minetest Game](https://github.com/luanti-org/minetest_game), taken from Ubuntu's `minetest-data` 5.6.1 | **CC0-1.0** | above |
| Steps on gravel | the same folder | Ali_6868 on Freesound ([pack 21608](https://freesound.org/people/Ali_6868/packs/21608/)), as cut for [C-Dogs SDL](https://cxong.github.io/cdogs-sdl/), taken from Ubuntu's `cdogs-sdl-data` 2.0.0 | **CC0-1.0** | above |
| Wind (all three), leaves | the same folder | Felix Blume ([217506](https://freesound.org/s/217506/)) on Freesound, as cut for [Blanket](https://github.com/rafaelmardojai/blanket), taken from Ubuntu's `blanket` 0.8.0; keweldog ([181801](https://freesound.org/s/181801/)) and joseph.larralde ([352421](https://freesound.org/s/352421/)), taken from the npm package [`com.mavrodiev.asset-library` 1.4.0](https://www.npmjs.com/package/com.mavrodiev.asset-library/v/1.4.0) | **CC0-1.0** | above |
| Running, with what is above for each ground | the same folder | conleec ([148466](https://freesound.org/s/148466/), quick steps on boards), cris ([167685](https://freesound.org/s/167685/), on concrete) and Fission9 ([521587](https://freesound.org/s/521587/), on grass) on Freesound, from the same npm package | **CC0-1.0** | above |
| Thunder, sliding doors, the drum of a gate, and the drips and bubbles of a swimmer | the same folder | [SFX Kit](https://github.com/wyzowl/sfx-kit) by Wyzowl, taken from the npm package [`@fastmotion/sfx` 0.7.0](https://www.npmjs.com/package/@fastmotion/sfx/v/0.7.0) | **CC0-1.0** | above |
| Splashes, wading, swimming and diving | the same folder | "100 CC0 SFX" by rubberduck on [OpenGameArt](https://opengameart.org/content/100-cc0-sfx), taken from the npm package [`media-cut-workbench-sounds-sfx` 0.1.0](https://www.npmjs.com/package/media-cut-workbench-sounds-sfx/v/0.1.0) | **CC0-1.0** | above |
| The instruments that play the music | `frontend/public/sounds/music` ([its notice](../frontend/public/sounds/LICENSE.txt)) | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios, taken from the npm packages [`tiny-orchestra` 0.2.0](https://www.npmjs.com/package/tiny-orchestra/v/0.2.0) and [`@minicut/music-samples-1`](https://www.npmjs.com/package/@minicut/music-samples-1/v/1.0.0) and [`-2` 1.0.0](https://www.npmjs.com/package/@minicut/music-samples-2/v/1.0.0) | **CC0-1.0** | 7.2 MB |

`scripts/people/bake.mjs` makes those files again from the package, whose integrity is `sha512-qgfC8Y6zxFBqHnEQpLPBw77ork592V7IMYHe+UEmNWWqC7qPsPvtYW8VvFeMNxkH7yOGXRmckuMUQL0u1udtGQ==`. It needs [`meshoptimizer`](https://github.com/zeux/meshoptimizer) (MIT) and [`sharp`](https://sharp.pixelplumbing.com) (Apache-2.0) on the computer that runs it; neither is part of the studio. `scripts/people/woven.mjs` draws the straw, cotton and wool of hats and scarves, `scripts/people/coats.mjs` sews the long coat and the raincoat onto two of the jackets, `scripts/people/pores.mjs` the relief of skin, and `scripts/people/comb.mjs` draws the strands of long hair along the way the original pictures run; nothing in those is copied. The same package holds motion capture from Carnegie Mellon University, which isn't CC0 and isn't used: people move by the studio's own code.

`art/sounds.py` and `art/music.py` make the sounds and the music again from those packages, whose checksums they hold. The five pieces were written for All Floors AI; their notes are in `art/music.py`. They need NumPy and SciPy (BSD) and FFmpeg on the computer that runs them; none of those is part of the studio. Wind, rain, crickets, birds, fire and the notes of chimes aren't recordings: `sounds.py` makes them.

## 9. Studio development tools

These npm dev dependencies lint and test the studio. They are never part of the built studio, and they use no GPU. Together they add 110 packages, about 40 MB in `frontend/node_modules`.

| Tool | Version | License | Used by |
|---|---|---|---|
| [ESLint](https://eslint.org) and `@eslint/js` | `^10.17.0`, `^10.0.1` | **MIT** | `npm run lint` |
| [typescript-eslint](https://typescript-eslint.io) | `^8.76.0` | **MIT** | `npm run lint` |
| [eslint-plugin-react-hooks](https://www.npmjs.com/package/eslint-plugin-react-hooks) | `^7.1.1` | **MIT** | `npm run lint` |
| [globals](https://www.npmjs.com/package/globals) | `^17.15.0` | **MIT** | `npm run lint` |
| [Vitest](https://vitest.dev) | `^5.1.2` | **MIT** | `npm test` |
