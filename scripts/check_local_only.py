"""Local-only and zero-cost guard.

AGENTS.md promises that nothing in this project costs money and nothing leaves
the PC. This check makes the promise enforceable: it fails when the code or the
dependency lists bring in a paid AI service, or when a server listens beyond
this machine.

It is a tripwire for honest mistakes, not a sandbox. When it fires on something
that really is free and local, change the code so the reason is obvious, or add
the exact line to ALLOWED with a comment, in a PR the owner approves.

Usage: python scripts/check_local_only.py   (exits 1 on a finding)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Python and npm packages for paid, hosted AI or media APIs.
PAID_PACKAGES = {
    "openai", "anthropic", "google-generativeai", "google-genai", "google-cloud-aiplatform",
    "vertexai", "cohere", "mistralai", "groq", "together", "replicate", "fireworks-ai",
    "elevenlabs", "assemblyai", "deepgram-sdk", "stability-sdk", "huggingface-hub[inference]",
    "langchain-openai", "langchain-anthropic", "langchain-google-genai", "boto3", "azure-ai-inference",
    "@anthropic-ai/sdk", "@google/generative-ai", "@google/genai", "@mistralai/mistralai",
    "groq-sdk", "cohere-ai", "@aws-sdk/client-bedrock-runtime", "@azure/openai", "ai",
    "@ai-sdk/openai", "@ai-sdk/anthropic", "@ai-sdk/google",
}

# Hosts of paid AI, speech and 3D-generation APIs. Local servers use 127.0.0.1.
PAID_HOSTS = [
    "api.openai.com", "api.anthropic.com", "generativelanguage.googleapis.com", "aiplatform.googleapis.com",
    "api.cohere.ai", "api.cohere.com", "api.mistral.ai", "api.groq.com", "api.together.xyz",
    "api.together.ai", "api.replicate.com", "api.fireworks.ai", "openrouter.ai", "api.deepseek.com",
    "api.x.ai", "api.perplexity.ai", "api.elevenlabs.io", "api.assemblyai.com", "api.deepgram.com",
    "api.stability.ai", "api.meshy.ai", "api.tripo3d.ai", "api.lumalabs.ai", "api.rodin.ai",
    "api-inference.huggingface.co", "router.huggingface.co", "bedrock-runtime", "openai.azure.com",
]

# Exact "path:line text" entries that are known to be fine. Keep this short.
ALLOWED: set[str] = set()

SOURCE_DIRS = ["backend/app", "frontend/src", "scripts", "frontend/vite.config.ts"]
SOURCE_SUFFIXES = {".py", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".sh", ".ps1", ".bat", ".json"}
SKIP_FILES = {"scripts/check_local_only.py"}

WIDE_BIND = re.compile(r"""["'](0\.0\.0\.0|::)["']|--host[= ]+(0\.0\.0\.0|::)\b|host\s*[:=]\s*true\b""")


def _requirement_names(path: Path) -> list[str]:
    names = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line or line.startswith(("-r", "--")):
            continue
        names.append(re.split(r"[<>=!~;\s]", line, maxsplit=1)[0].lower())
    return names


def check_dependencies() -> list[str]:
    findings = []
    for req in sorted((ROOT / "backend").glob("requirements*.txt")):
        for name in _requirement_names(req):
            if name in PAID_PACKAGES:
                findings.append(f"{req.relative_to(ROOT)}: paid AI package '{name}'")
    package_json = ROOT / "frontend" / "package.json"
    if package_json.is_file():
        manifest = json.loads(package_json.read_text(encoding="utf-8"))
        for section in ("dependencies", "devDependencies", "optionalDependencies"):
            for name in manifest.get(section, {}):
                if name in PAID_PACKAGES:
                    findings.append(f"frontend/package.json: paid AI package '{name}' in {section}")
    return findings


def _source_files() -> list[Path]:
    files: list[Path] = []
    for entry in SOURCE_DIRS:
        path = ROOT / entry
        if path.is_file():
            files.append(path)
        elif path.is_dir():
            files.extend(p for p in path.rglob("*") if p.is_file() and p.suffix in SOURCE_SUFFIXES)
    return [f for f in files if f.relative_to(ROOT).as_posix() not in SKIP_FILES]


def check_sources() -> list[str]:
    findings = []
    for path in _source_files():
        rel = path.relative_to(ROOT).as_posix()
        for number, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            key = f"{rel}:{line.strip()}"
            if key in ALLOWED:
                continue
            lowered = line.lower()
            for host in PAID_HOSTS:
                if host in lowered:
                    findings.append(f"{rel}:{number}: calls a paid AI API ({host})")
            if WIDE_BIND.search(line):
                findings.append(f"{rel}:{number}: listens beyond this PC; bind to 127.0.0.1")
    return findings


def main() -> int:
    findings = check_dependencies() + check_sources()
    if findings:
        print("Local-only and zero-cost guard failed. AGENTS.md: nothing may cost money or leave this PC.\n")
        for finding in findings:
            print(f"  - {finding}")
        print("\nUse a free model that runs locally instead, or ask the owner in an issue first.")
        return 1
    print(f"Local-only and zero-cost guard passed: {len(_source_files())} source files and the dependency lists are clean.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
