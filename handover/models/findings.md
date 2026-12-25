# Which AI does which job in All Floors AI (Dec 25, 2026, 20:58 UTC)

Claims to check, not orders. Each line says where it comes from. "Maker" means the maker's own page, read on Dec 25, 2026. Nothing below was run on a graphics card by us, except today's model on the owner's PC (docs/MODELS.md).

His rule: Windows 11, RTX 4070 Laptop with 8 GB, 32 GB of RAM, free, licence for games that are sold. No model changes without his yes.

| Job | Now | Pick | Size | Licence | Graphics memory | Why, and what is against it |
|---|---|---|---|---|---|---|
| Understand a request, write the scene, spell, enemy or change | Qwen3-VL-8B Q4_K_M (2025) | Try Qwen3.5-9B Q4_K_M (Feb 2026), switch only if it wins the test (#463) | 5.68 GB (today 5.03) | Apache-2.0 (maker) | today 6.4 to 6.5 GB measured at 8k; 9B by calculation about the same with 16k | IFEval 91.5, BFCL-V4 66.1 (maker). Only 8 of 32 layers keep a long memory: 0.25 GB for 8k against 1.12 GB. Thinks out loud unless started with `--reasoning off`. Qwen publishes no small file itself that we found; unsloth's and bartowski's are the known ones |
| the same, second try | | Gemma 4 E4B, Google's own Q4_0 file | 5.15 GB | Apache-2.0 (maker) | fits | Tau2 42.2 against 69.0 of its 12B sister, which is 6.98 GB and too tight |
| the same, stronger choice later (#464) | | Qwen3.6-35B-A3B, UD-IQ4_XS | 17.7 GB, mostly in the PC's memory | Apache-2.0 | part of it | 32.8 tokens a second on a laptop RTX 3070 with 8 GB (XDA, Oct 22, 2026, IQ4_XS, 28 layers in RAM). Qwen4-35B-A3B (Dec 4, 2026) needs 21.9 GB of RAM at Q4 (a user with 48 GB): too much beside Windows on 32 GB |
| Read a picture | Qwen3-VL-8B with its picture part (merged in #394) | The same model as above: Qwen3.5-9B and Gemma 4 read pictures too | about 1 GB more | Apache-2.0 | picture part stays in RAM | One model for both jobs. Compare ten pictures before a switch: Qwen3-VL was made for pictures, so it may be better there |
| Make an object from a picture | Pixal3D int8 in ComfyUI (#374) | Keep | 5.6 GB + 4.4 GB of helpers | MIT (maker, no region or user limits) | not proven on 8 GB | Somebody made objects on an RTX 4060 8 GB in about 9 min with textures (quoted in aigengame/BYORig #48). Against: a test capped at 7.5 GiB still peaked at 9.9 GB on the whole card (dev.to, Dec 24). TRELLIS.2 (MIT) has a better guessed back but wants more memory. Hunyuan3D: licence leaves out EU, UK, South Korea. TRELLIS 3: no weights out |
| Make a sound | none (recorded sounds), ticket #404 | MOSS-SoundEffect v2.0 | 11.2 GB | Apache-2.0 (maker) | not stated by the maker, 6 to 8 GB estimated by others | Best one we may use freely. Popular but not allowed as default: Stable Audio 3 Small-SFX (light, 2 GB, but its licence ends above $1M a year), Woosh by Sony (non-commercial) |
| Make music | five pieces made for us, ticket #405 | ACE-Step 1.5, 2B turbo with the 0.6B planner | 10.1 GB | MIT (maker) | 6 to 8 GB (maker's table) | Can redo a part of a piece. The XL version needs 12 GB or more: the heavier version |
| Make people | our own bodies and clothes from MakeHuman (CC0), read by rules | No AI model. Let the understanding model fill in the description | 0 | | 0 | Every slider stays editable, which a made mesh would lose |
| Make surfaces | code only, ticket #278 | Z-Image-Turbo, which #374 already downloads for "from words" | 0 more (12.2 GB with #374) | Apache-2.0 (maker) | maker says 16 GB; smaller int8 file in ComfyUI unproven on 8 GB | No extra download. Roughness and bumps from code first. Comfy Tatami (Apache-2.0, Dec 16, 2026) makes them from a picture, but sits on a 20B model: heavier version |
| Speak | Windows' own voices, #190 | Pocket TTS, as in #190 | small | program MIT, voice CC BY 4.0 | none, runs on the processor | Not looked at again here. Qwen3-TTS (Apache-2.0) speaks Spanish and takes directions in words, but wants the graphics card |
| Listen | nothing, #189 | Parakeet TDT 0.6B v3 beside whisper large-v3-turbo | 0.6 to 1.6 GB | CC BY 4.0 (credit needed) / MIT | none, runs on the processor | Spanish: 3.4 to 4.4% wrong words, English 4.9 to 6.8% (maker). Whisper knows 99 languages |

## What fits together
One large model at a time on 8 GB (#465). Speaking and listening stay on the processor, so they can run beside it. Nothing large while Play runs.

## Found on the way
1. **No model is asked about spells today.** `generation.py` `chat_edit` calls `spell_chat.read` first. "A ghost ship 20 feet tall" gave 12 ice shards that reach 6.1 m (it took the 20 feet for the reach), and the answer never says that there is no ship. Dark glass is refused. So a better model alone changes nothing for "any spell": the format has to grow first (#430), then the model fills it in (#435).
2. **The local AI runs out of room** (#462). In new worlds with 90 to 554 objects, 500 to 972 of 8,192 tokens are left for an answer that may take 1,200. Script: `room.py` here.
3. The 50 usual requests can't tell models apart, all pass.

## The test
Branch `claude/best-ai-models-2htnaw` (9c08374), no pull request yet: `scripts/compare_models.py`, `scripts/data/hard_cases.json`, `backend/tests/test_compare_models.py` (11 tests, pass). 28 requests: 14 chat, 10 open spells, 4 worlds. Steps for the PC are in #463.
`SPELL_SCHEMA` in it is only the test's own. When #430 has the real format, put that in its place and keep the sentences.

## Where to go on (Dec 25, 21:14 UTC)
The owner agreed to compare three AIs on GitHub's free machines, and wants to make the picked one his own later and change it freely: Qwen, ticket #475.

1. The comparison runs without anybody: https://github.com/SamuelPinoP/All-Floors-AI/actions/runs/51848438273 (workflow `compare-models.yml` on the branch, up to 5 h 40 min for each of three jobs, started 21:12 UTC).
2. Read it: `gh api repos/SamuelPinoP/All-Floors-AI/actions/runs/51848438273/jobs`, then for each job `gh api repos/SamuelPinoP/All-Floors-AI/actions/jobs/<id>/logs`. The step "Every answer" prints the table and every answer. Files are kept 90 days as `answers-0` to `answers-2`.
3. Look at the answers that failed before trusting a mark: a check may be too strict, or an answer may have been cut short. Say so in #463.
4. Put the table into #463. Suggest a change only when a model gets at least 3 more of 28 right than today's. Then one question to the owner, and the steps of #463 on his PC for speed and graphics memory.
5. Change nothing in the app before his yes. Open the pull request for the test (without `compare-models.yml`, or with it started by hand only) when GitHub's queue is short.
6. If a job failed at the start: this cloud computer may not read Hugging Face or llama.cpp's releases, so names of files were taken from their pages. Fix the name in the workflow and push once.

## An AI of his own (#475), what was read
- Qwen3.5: Apache-2.0. Full precision training of 9B takes 22 GB, 4B 10 GB (Unsloth's page). Training straight on the packed file: 4B peaked at 4.36 GB on a large card; nothing published for 9B. Unsloth advises against the older 4-bit way for Qwen3.5.
- Qwen4-35B-A3B on 8 GB + 32 GB of RAM: Unsloth says it fits. About 100 s a step with most of it on disk, so 1,000 steps are about 28 h (DigiAlps' arithmetic). Running it needs 21.9 GB of RAM.
- The Blender example (Towards Data Science, Dec 4, 2026, Qwen3.8-27B, 24 GB card, 6 h, 42 to 85 of 100 scripts ran) used answers from a company's AI. We don't.
- Training code is published for both Pixal3D (May 2026) and TRELLIS.2, both MIT. No memory figure for training on either page.
- Unsloth: core Apache-2.0, its window AGPL-3.0, runs on Windows.

## Sources
Makers: huggingface.co/Qwen/Qwen3.5-9B, /Qwen/Qwen4-35B-A3B, /google/gemma-4-E4B-it-qat-q4_0-gguf, /google/gemma-4-12B-it-qat-q4_0-gguf, /TencentARC/Pixal3D, /OpenMOSS-Team/MOSS-SoundEffect-v2.0, /Tongyi-MAI/Z-Image-Turbo, /nvidia/parakeet-tdt-0.6b-v3, github.com/ace-step/ACE-Step-1.5, blog.comfy.org (Tatami).
Others: xda-developers.com (Oct 22), note.com/nobukofu_dev (Qwen4 on 8 GB), dev.to/furkangozukara (Pixal3D against TRELLIS.2, Dec 24), freakyjolly.com (sound models), openwhispr.com (listening).
