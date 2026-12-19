# Milestone 4 chat evaluation

Measured 2026-12-18 UTC on Windows 11, RTX 4070 Laptop 8 GB and 32 GB RAM.
Model: Qwen3-VL 8B Instruct Q4_K_M through llama.cpp. Python 3.14.0.

| Metric | Result |
|---|---:|
| Passed | 50/50 (100%) |
| p50 wall time | 1,056.5 ms |
| p95 wall time | 1,941.95 ms |
| Model output throughput | 41.11 tokens/s |
| Repair attempts | 0 |
| Normalized model responses | 6 |
| Deterministic fallbacks | 0 |
| Execution errors | 0 |

## Method

Run from the repository folder with the installed local model.

```powershell
.\.venv\Scripts\python.exe scripts\eval_chat.py --machine "Windows 11, RTX 4070 Laptop 8 GB, 32 GB RAM"
```

The script uses a temporary database and a fresh copy of the same small scene
for each message in [the case file](../../scripts/data/chat_cases.json).
It checks object kinds, counts, colours, heights within 5%, and lighting.
An assertion must pass and the response must come from the local model to
count as a pass. The model is loaded before timing begins. Wall time includes
interpretation, any repair and applying the edit. Percentiles use linear
interpolation. Throughput divides the output tokens of local-AI responses by
their combined inference time, including repairs. Fallbacks are excluded from
that throughput calculation. Repairs count extra model attempts.

Six responses needed normalization to place the explicitly requested hex
color on the new tree and prevent an unrelated update. The model selected
the add action and tree kind. The earlier run passed 38/50 with six fallbacks.
The previous published measurement passed 39/50. These results cover one
machine and one run each. They do not establish accuracy for arbitrary scenes
or prompts. The owner set a 100% target on this suite in [#20](https://github.com/SamuelPinoP/All-Floors-AI/issues/20#issuecomment-7856277556).

The [raw results](m4-chat.json) include every case and its failed assertions.
