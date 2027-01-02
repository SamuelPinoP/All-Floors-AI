"""Runtime configuration.

Every path can be overridden with an environment variable so the app can be
installed anywhere. Nothing here requires administrator rights.
"""

from __future__ import annotations

import os
import math
from dataclasses import dataclass
from pathlib import Path

from app.security import LOCAL_HOSTS

ROOT = Path(__file__).resolve().parents[2]


def _path(name: str, default: Path) -> Path:
    raw = os.environ.get(name)
    return Path(raw).expanduser().resolve() if raw else default.resolve()


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    frontend_dist: Path
    llama_server: Path
    model_path: Path
    mmproj_path: Path
    llama_port: int
    llama_ctx: int
    llm_timeout_s: float
    auto_start_model: bool
    allow_heuristic_fallback: bool
    log_path: Path
    story_height_m: float = 3.0
    # Host names the API answers to (any port). Tests add their client's host here.
    allowed_hosts: tuple[str, ...] = LOCAL_HOSTS

    @property
    def db_path(self) -> Path:
        return self.data_dir / "prompt2world.db"

    @property
    def sounds_dir(self) -> Path:
        """Where the sounds are kept that people brought."""
        return self.data_dir / "sounds"

    @property
    def models_dir(self) -> Path:
        """The models that people brought or had made, each once."""
        return self.data_dir / "models"

    @property
    def pictures_dir(self) -> Path:
        """Where the pictures of surfaces are kept that came back from another program."""
        return self.data_dir / "pictures"

    @property
    def maker_dir(self) -> Path:
        """Where the optional program that makes objects is."""
        return self.log_path.parent.parent / "object-maker"

    @property
    def further_dir(self) -> Path:
        """Where things wait that went out to be improved in another program."""
        return self.data_dir / "further"

    @property
    def llama_url(self) -> str:
        return f"http://127.0.0.1:{self.llama_port}"

    @property
    def model_configured(self) -> bool:
        return self.llama_server.is_file() and self.model_path.is_file()

    @property
    def model_mode(self) -> str:
        """Tell the UI exactly what will run. No ambiguity about locality."""
        if self.model_configured:
            return "local_llm"
        return "heuristic"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_path.parent.mkdir(parents=True, exist_ok=True)


def default_settings(root: Path = ROOT) -> Settings:
    data_dir = _path("P2W_DATA_DIR", root / "backend" / "data")
    try:
        story_height_m = float(os.environ.get("P2W_STORY_HEIGHT_M", "3.0"))
    except ValueError as exc:
        raise ValueError("P2W_STORY_HEIGHT_M must be a finite value greater than zero metres.") from exc
    if not math.isfinite(story_height_m) or story_height_m <= 0:
        raise ValueError("P2W_STORY_HEIGHT_M must be a finite value greater than zero metres.")
    return Settings(
        data_dir=data_dir,
        frontend_dist=_path("P2W_FRONTEND_DIST", root / "frontend" / "dist"),
        llama_server=_path("P2W_LLAMA_SERVER", root / ".runtime" / "llama" / "llama-server.exe"),
        model_path=_path(
            "P2W_MODEL_PATH",
            root / ".runtime" / "models" / "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
        ),
        mmproj_path=_path(
            "P2W_MMPROJ_PATH",
            root / ".runtime" / "models" / "mmproj-Qwen3VL-8B-Instruct-F16.gguf",
        ),
        llama_port=int(os.environ.get("P2W_LLAMA_PORT", "8080")),
        llama_ctx=int(os.environ.get("P2W_LLAMA_CTX", "8192")),
        llm_timeout_s=float(os.environ.get("P2W_LLM_TIMEOUT", "240")),
        auto_start_model=os.environ.get("P2W_AUTO_START_MODEL", "1") == "1",
        allow_heuristic_fallback=os.environ.get("P2W_ALLOW_HEURISTIC", "1") == "1",
        log_path=root / ".runtime" / "logs" / "llama-server.log",
        story_height_m=story_height_m,
    )
