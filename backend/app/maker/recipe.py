"""What the models are asked to do, step by step.

The steps run in ComfyUI, a free program that knows both models. Each step has a name, a kind and what goes
into it; `[name, 0]` is the first thing that the step called `name` gives. The object's steps follow ComfyUI's own
example for Pixal3D, with sizes that fit a graphics card with 8 GB: https://docs.comfy.org/tutorials/3d/pixal3d
"""

from __future__ import annotations

from typing import Any

Graph = dict[str, dict[str, Any]]

# How finely the model works, in steps along the longest side. 1536 needs more than 8 GB.
GRID = 1024
FACES = 60_000
PICTURE = 2048
# What the runner prints while it works: one bar for each of these.
OBJECT_STAGES = ("Finding its shape", "Working out its form", "Adding detail", "Painting it", "Finishing the model")
PICTURE_STAGES = ("Drawing a picture of it", "Drawing a picture of it")
# The model sees one thing by itself, whole, in even light.
ALONE = ("{words}. One single object, shown whole and centred, three-quarter view from slightly above, "
         "plain light grey background, soft even light, no shadow on the ground, no text.")


def step(kind: str, **inputs: Any) -> dict[str, Any]:
    return {"class_type": kind, "inputs": inputs}


def _sample(model: str, given: str, latent: tuple[str, int], seed: int, steps: int, guidance: float,
            sampler: str = "euler", schedule: str = "normal", other: tuple[str, int] | None = None) -> dict[str, Any]:
    return step("KSampler", model=[model, 0], positive=[given, 0], negative=list(other or (given, 1)),
                latent_image=list(latent), seed=seed, steps=steps, cfg=guidance, sampler_name=sampler,
                scheduler=schedule, denoise=1)


def picture_steps(words: str, seed: int) -> Graph:
    """A picture of one thing, from words."""
    return {
        "model": step("UNETLoader", unet_name="z_image_turbo_int8_convrot.safetensors", weight_dtype="default"),
        "even": step("ModelSamplingAuraFlow", model=["model", 0], shift=3),
        "reader": step("CLIPLoader", clip_name="qwen_3_4b_fp8_mixed.safetensors", type="lumina2", device="default"),
        "vae": step("VAELoader", vae_name="ae.safetensors"),
        "words": step("CLIPTextEncode", clip=["reader", 0], text=ALONE.format(words=words.strip().rstrip("."))),
        "nothing": step("ConditioningZeroOut", conditioning=["words", 0]),
        "empty": step("EmptySD3LatentImage", width=1024, height=1024, batch_size=1),
        "drawn": _sample("even", "words", ("empty", 0), seed, 8, 1, "res_multistep", "simple", ("nothing", 0)),
        "picture": step("VAEDecode", samples=["drawn", 0], vae=["vae", 0]),
        "save": step("SaveImage", images=["picture", 0], filename_prefix="picture"),
    }


def object_steps(picture: str, seed: int, grid: int = GRID, faces: int = FACES, side: int = PICTURE) -> Graph:
    """A model with colour, roughness, metal, bumps and shade, from a picture that the runner has."""
    return {
        # The thing without what is behind it, and how the camera saw it.
        "photo": step("LoadImage", image=picture),
        "cutter": step("LoadBackgroundRemovalModel", bg_removal_name="birefnet.safetensors"),
        "outline": step("RemoveBackground", bg_removal_model=["cutter", 0], image=["photo", 0]),
        "thing": step("ImageCropToMask", images=["photo", 0], masks=["outline", 0], width=1024, height=1024,
                      pad_factor=1.1, grow_mask=0, background="#000000"),
        "eye": step("CLIPVisionLoader", clip_name="dino_v3_L_naf_fp32.safetensors"),
        "measure": step("LoadMoGeModel", model_name="moge_2_vitl_normal_fp16.safetensors"),
        "depth": step("MoGeInference", moge_model=["measure", 0], image=["thing", 0], resolution_level=9,
                      fov_x_degrees=0, batch_size=4, force_projection=True, apply_mask=True, refine_steps=3),
        "angle": step("MoGeGeometryToFOV", moge_geometry=["depth", 0], axis="horizontal", unit="degrees"),
        "seen": step("Pixal3DConditioning", clip_vision_model=["eye", 0], image=["thing", 0],
                     camera_angle_x=["angle", 0]),
        # The model, guided less towards the end of each pass, as its makers do.
        "model": step("UNETLoader", unet_name="pixal3d_int8_convrot.safetensors", weight_dtype="default"),
        "shape_vae": step("VAELoader", vae_name="trellis_2_shape_vae_bf16.safetensors"),
        "paint_vae": step("VAELoader", vae_name="trellis_2_texture_vae_bf16.safetensors"),
        "rough_end": step("CFGOverride", model=["model", 0], cfg=1, start_percent=0.667, end_percent=1),
        "rough_scale": step("RescaleCFG", model=["rough_end", 0], multiplier=0.7),
        "rough_model": step("ModelSamplingSD3", model=["rough_scale", 0], shift=5),
        "fine_end": step("CFGOverride", model=["model", 0], cfg=1, start_percent=0.769, end_percent=1),
        "fine_model": step("RescaleCFG", model=["fine_end", 0], multiplier=0.5),
        # Which places in space it fills.
        "empty": step("EmptyTrellis2LatentStructure", batch_size=1),
        "filled": _sample("rough_model", "seen", ("empty", 0), seed, 12, 7.5),
        "places": step("VaeDecodeStructureTrellis2", samples=["filled", 0], vae=["shape_vae", 0], resolution="32"),
        # Its form there, first coarse and then fine.
        "coarse": step("Trellis2ShapeStage", positive=["seen", 0], negative=["seen", 1], voxel=["places", 0]),
        "coarse_form": _sample("fine_model", "coarse", ("coarse", 2), seed, 20, 7.5),
        "fine": step("Trellis2UpsampleStage", positive=["coarse", 0], negative=["coarse", 1],
                     shape_latent=["coarse_form", 0], vae=["shape_vae", 0], target_resolution=grid),
        "fine_form": _sample("fine_model", "fine", ("fine", 2), seed, 12, 7.5, "euler", "simple"),
        "dense": step("VaeDecodeShapeTrellis", samples=["fine_form", 0], vae=["shape_vae", 0]),
        # What it is made of.
        "surface": step("Trellis2TextureStage", positive=["fine", 0], negative=["fine", 1],
                        shape_latent=["fine_form", 0]),
        "painted": _sample("model", "surface", ("surface", 2), seed, 12, 1),
        "colours": step("VaeDecodeTextureTrellis", samples=["painted", 0], vae=["paint_vae", 0],
                        shape_subdivides=["dense", 1]),
        # A closed, light shape with its pictures baked from the dense one, ready for a game.
        "closed": step("RemeshMesh", **{
            "mesh": ["dense", 0], "resolution": 512, "sign_mode": "solid", "sign_mode.fill": 20, "sign_mode.qef": False,
            "band": 1, "project_back": 0, "fix_poles": False, "smooth_iters": 3, "drop_small_components": 0.01,
            "precluster_max_verts": 20_000_000}),
        "light": step("DecimateMesh", mesh=["closed", 0], target_face_count=faces, placement_mode="midpoint"),
        "smooth": step("MeshSmoothNormals", mesh=["light", 0], crease_angle=180),
        "flat": step("UnwrapMesh", mesh=["smooth", 0], segmenter="pec", resolution=side, padding=2,
                     weld_distance=0.0002),
        "paint": step("BakeTextureFromVoxel", mesh=["flat", 0], voxel_colors=["colours", 0], texture_size=side,
                      reference_mesh=["dense", 0]),
        "bumps": step("BakeNormalMapFromMesh", low_poly=["flat", 0], high_poly=["closed", 0], resolution=side,
                      cage_distance=0.05, ignore_backfaces=True),
        "shade": step("BakeAmbientOcclusion", low_poly=["flat", 0], high_poly=["closed", 0], resolution=1024,
                      samples=64, max_distance=0.71, strength=1, bias=0.01),
        "dressed": step("ApplyTextureToMesh", mesh=["flat", 0], base_color=["paint", 0], metallic=["paint", 1],
                        roughness=["paint", 2], occlusion=["shade", 0], normal_map=["bumps", 0]),
        "save": step("SaveGLB", mesh=["dressed", 0], filename_prefix="object"),
    }


def broken_links(graph: Graph) -> list[str]:
    """Inputs that point at a step that isn't there."""
    return [f"{name}.{key} -> {value[0]}" for name, item in graph.items() for key, value in item["inputs"].items()
            if isinstance(value, list) and value[0] not in graph]
