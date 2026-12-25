"""The optional downloads that make objects: the program that runs the models, and the models.

Every file has a fixed version and checksum and comes from its makers' own page, so nothing else can be
installed. docs/MODELS.md lists the licenses.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.config import Settings
from app.first_run_model import File, LocalAiSetup, fetcher
from app.model_transfer import stage

RUNNER = File(
    "object-runner.7z",
    "https://github.com/Comfy-Org/ComfyUI/releases/download/v0.49.0/ComfyUI_windows_portable_nvidia.7z",
    "e9b0c0ca2cb171082f814489e106e377aaa20034aa3a9acb3ffd32667e95405d",
)
HUB = "https://huggingface.co/Comfy-Org"


@dataclass(frozen=True)
class Weights(File):
    folder: str


def _weights(folder: str, repository: str, commit: str, path: str, digest: str) -> Weights:
    return Weights(path.rsplit("/", 1)[-1], f"{HUB}/{repository}/resolve/{commit}/{path}", digest, folder)


#: What turns a picture into an object, 9.9 GB.
OBJECT = (
    _weights("diffusion_models", "Pixal3D", "56bbd801161eaa27d48cbf18b351f7c966f774e0",
             "diffusion_models/pixal3d_int8_convrot.safetensors",
             "4621eac3b715484f79303c7152af641fe0b2b14f4d0e3d394fd6922d00f955ec"),
    _weights("vae", "Pixal3D", "c4de6fadab45d36cf799dfcbce9d05ce8a4379a1",
             "vae/trellis_2_shape_vae_bf16.safetensors",
             "de0cb4949a76c59ee5c091a995a69bcc8c51d5aeda939f0c641a50d2a72341f4"),
    _weights("vae", "Pixal3D", "049bf120af63e106ac035e2081a30ae00aa8b22c",
             "vae/trellis_2_texture_vae_bf16.safetensors",
             "714e5ebf094a610e12a8e3b5175c18a62f37f6ea4218acb6073644456b73ab0e"),
    _weights("clip_vision", "Pixal3D", "7acd6a6de0f1cc5edd98290b33c1539c426b7283",
             "clip_vision/dino_v3_L_naf_fp32.safetensors",
             "4ad2ec4e0879a5b5b04cd97325cc37da954a7b6edca5170b86510f17f2b2290f"),
    _weights("geometry_estimation", "MoGe", "7f19f325949e1e7bb31c720333936f03cf932f57",
             "geometry_estimation/moge_2_vitl_normal_fp16.safetensors",
             "cb1a692d03235671e959e81360d7b4d9f44aefadb1f852d6ca6aa17799d5e31f"),
    _weights("background_removal", "BiRefNet", "884af709e9b795d89dafbf97f29c8d6a2386f5c6",
             "background_removal/birefnet.safetensors",
             "9ab37426bf4de0567af6b5d21b16151357149139362e6e8992021b8ce356a154"),
)
#: What draws a picture from words first, 12.2 GB.
WORDS = (
    _weights("diffusion_models", "z_image_turbo", "d24c4cf2a0cd98a42f23467e27e3d76ee9438b8e",
             "split_files/diffusion_models/z_image_turbo_int8_convrot.safetensors",
             "be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635"),
    _weights("text_encoders", "z_image_turbo", "2f862278568d3f0a83167a16e5f11094da6dee72",
             "split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors",
             "72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15"),
    _weights("vae", "z_image_turbo", "93fae7d7f6189cc408fdd7cec36c91447b8506a2", "split_files/vae/ae.safetensors",
             "afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38"),
)


def python_of(folder: Path) -> Path:
    return folder / "python_embeded" / "python.exe"


def weights_of(folder: Path, files: tuple[Weights, ...]) -> list[Path]:
    return [folder / "ComfyUI" / "models" / file.folder / file.name for file in files]


def unpack(archive: Path, folder: Path) -> None:
    """Windows' own tar reads this kind of archive, so no other program is needed."""
    tar = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "tar.exe"
    command = [str(tar) if tar.is_file() else "tar", "-xf", str(archive), "-C", str(folder)]
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    done = subprocess.run(command, capture_output=True, text=True, errors="replace",  # noqa: S603 - fixed command
                          creationflags=flags, check=False)
    if done.returncode:
        raise OSError("Windows could not unpack the object maker. Update Windows 11, then try again.")


def install(
    folder: Path, staging: Path, files: tuple[Weights, ...], report: Callable[[dict], None],
    cancelled: Callable[[], bool], transfer=stage, extract: Callable[[Path, Path], None] = unpack,
) -> None:
    names = [RUNNER.name, *(file.name for file in files)]
    fetch = fetcher(names, staging, "Downloading the object maker", report, cancelled, transfer)
    if not python_of(folder).is_file():
        if folder.exists() and any(folder.iterdir()):
            raise OSError("The object maker's folder already contains files. Existing files were preserved.")
        archive = fetch(RUNNER)
        report({"message": "Unpacking the object maker", "done": 0, "total": None, "step": 1})
        # Beside its place, so that it appears there at once and whole.
        unpacked = staging / f"unpacked-{uuid.uuid4().hex}"
        unpacked.mkdir(parents=True)
        extract(archive, unpacked)
        found = [path.parent.parent for path in unpacked.glob("*/python_embeded/python.exe")]
        if len(found) != 1:
            raise ValueError("The object maker's archive did not hold what it should.")
        folder.parent.mkdir(parents=True, exist_ok=True)
        if folder.exists():
            folder.rmdir()
        found[0].rename(folder)
        shutil.rmtree(unpacked, ignore_errors=True)
        archive.unlink(missing_ok=True)
    for file, place in zip(files, weights_of(folder, files), strict=True):
        if not place.is_file():
            source = fetch(file)
            place.parent.mkdir(parents=True, exist_ok=True)
            source.rename(place)
    report({"message": "The object maker is ready", "done": 1, "total": 1, "step": len(names)})


class MakerSetup(LocalAiSetup):
    """The download for objects from pictures, or the one more for objects from words."""

    def __init__(self, settings: Settings, words: bool = False, run: Callable[..., None] = install) -> None:
        self.files = WORDS if words else OBJECT
        self.what = "Objects from words" if words else "The object maker"
        self.steps = 1 + len(self.files)
        self.space_gb = 14 if words else 20
        self._name = "words" if words else "objects"

        def begin(root: Path, report: Callable[[dict], None], cancelled: Callable[[], bool]) -> None:
            run(settings.maker_dir, self.staging(), self.files, report, cancelled)

        super().__init__(settings, begin)

    def installed(self) -> bool:
        folder = self.settings.maker_dir
        return python_of(folder).is_file() and all(path.is_file() for path in weights_of(folder, self.files))

    def staging(self) -> Path:
        return self.settings.maker_dir.with_name(f"{self.settings.maker_dir.name}-{self._name}-setup")
