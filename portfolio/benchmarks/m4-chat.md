# Milestone 4 chat evaluation

Measured 2026-12-18 UTC on Windows 11, RTX 4070 Laptop 8 GB and 32 GB RAM.
Model: Qwen3-VL 8B Instruct Q4_K_M through llama.cpp. Python 3.14.0.

| Metric | Result |
|---|---:|
| Passed | 39/50 (78%) |
| p50 wall time | 1,140 ms |
| p95 wall time | 2,693.05 ms |
| Model output throughput | 40.68 tokens/s |
| Repair attempts | 9 |
| Deterministic fallbacks | 5 |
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

The run missed the requested colours on six tree additions. Five other
commands used the deterministic fallback without satisfying the assertions.
These results cover one machine and one run. They do not establish accuracy
for arbitrary scenes or prompts. No pass threshold has been recorded yet.

The [raw results](m4-chat.json) include every case and its failed assertions.
