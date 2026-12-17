import base64
import io
import math
import struct
import zipfile
import zlib

import pytest

from app.engines.blockout import build_preview
from app.engines.erosion import hydraulic_erosion, thermal_erosion
from app.engines.noise import fbm_perlin, perlin
from app.engines.terrain import MASK_NAMES, build_terrain
from app.engines.terrain_export import _normal_map_png, export_terrain_zip
from app.sample import SAMPLE_BLUEPRINT
from app.schemas import EnvironmentBlueprint, TerrainSpec, WaterSpec


def _mountains() -> tuple[TerrainSpec, WaterSpec]:
    return (
        TerrainSpec(
            preset="mountains",
            size_m=900,
            relief_m=360,
            water_coverage=0.08,
            roughness=0.7,
            seed=20261,
        ),
        WaterSpec(river=True),
    )


def test_perlin_and_fbm_are_deterministic_and_bounded():
    values = [perlin(x * 0.37, y * 0.41, 42) for x in range(8) for y in range(8)]
    assert max(values) <= 1.1
    assert min(values) >= -1.1
    assert len({round(value, 4) for value in values}) > 10
    assert perlin(1.2, 3.4, seed=1) != perlin(1.2, 3.4, seed=2)

    fbm = [fbm_perlin(x * 0.21, y * 0.19, 7) for x in range(10) for y in range(6)]
    assert max(fbm) <= 1.1
    assert min(fbm) >= -1.1
    assert max(fbm) - min(fbm) > 0.2


def test_hydraulic_and_thermal_erosion_move_material():
    n = 41
    center = (n - 1) / 2
    cone = []
    for y in range(n):
        for x in range(n):
            cone.append(max(0.0, 1.0 - math.hypot(x - center, y - center) / (center + 1)))

    hydraulic = hydraulic_erosion(cone, n, seed=5, droplets=600, lifetime=24)
    assert hydraulic.stats["hydraulic_steps"] > 0
    assert hydraulic.stats["hydraulic_moved"] > 0
    assert hydraulic.heights != cone

    step = [0.85 if x < n // 2 else 0.2 for _ in range(n) for x in range(n)]
    thermal = thermal_erosion(step, n, iterations=3, talus=0.01)
    assert thermal.stats["thermal_moved"] > 0
    assert thermal.heights != step


def test_terrain_is_reproducible_from_the_seed():
    spec, water = _mountains()
    first = build_terrain(spec, water, resolution=65)
    second = build_terrain(spec, water, resolution=65)

    assert first.heights == second.heights
    assert first.masks == second.masks
    assert first.normals == second.normals
    assert first.rivers == second.rivers
    assert first.water_level_m == second.water_level_m


def test_resolution_and_placement_queries():
    spec, water = _mountains()
    field = build_terrain(spec, water, resolution=65)

    assert field.resolution == 65
    assert len(field.heights) == 65 * 65
    assert len(field.masks["rock"]) == 65 * 65
    assert all(0 <= value <= 255 for mask in field.masks.values() for value in mask)
    assert field.slope(0, 0) >= 0
    assert field.is_land(0, 0) is True  # dry mountain terrain

    center = field.heights[32 * 65 + 32]
    assert abs(field.height_at(0, 0) - center) < 0.01
    nx, ny, nz = field.normal_at(0, 0)
    assert abs(nx * nx + ny * ny + nz * nz - 1.0) < 1e-3


def test_island_water_coverage_is_close_to_the_request():
    spec = TerrainSpec(
        preset="island",
        size_m=800,
        relief_m=110,
        water_coverage=0.5,
        roughness=0.5,
        seed=404,
    )
    field = build_terrain(spec, WaterSpec(sea=True), resolution=97)
    covered = sum(1 for value in field.masks["water"] if value > 127) / (97 * 97)
    assert field.water_visible is True
    assert abs(covered - 0.5) < 0.06


def test_presets_produce_distinct_landforms():
    presets = ("island", "mountains", "canyon", "plateau", "valley", "lake")
    fields = {}
    for preset in presets:
        spec = TerrainSpec(
            preset=preset,
            size_m=800,
            relief_m=240,
            water_coverage=0.45 if preset in ("island", "lake") else 0.0,
            roughness=0.6,
            seed=99,
        )
        fields[preset] = build_terrain(spec, WaterSpec(sea=preset == "island", lake=preset == "lake"), resolution=65)

    for left in presets:
        for right in presets:
            if left < right:
                assert fields[left].heights != fields[right].heights

    plateau = fields["plateau"]
    n = plateau.resolution
    centre = plateau.heights[(n // 2) * n + n // 2]
    edge = plateau.heights[:n]
    assert centre > sum(edge) / len(edge)


def test_rivers_run_downhill_and_report_flow_direction():
    spec, water = _mountains()
    field = build_terrain(spec, water, resolution=97)

    assert field.rivers, "a river request should produce a river network"
    assert field.water_kind == "river"
    for river in field.rivers:
        points = river["points"]
        assert len(points) >= 2
        assert points[-1][1] <= points[0][1] + 0.5
        assert river["length_m"] > 0
        dx, dz = river["flow_direction"]
        assert abs(math.hypot(dx, dz) - 1.0) < 0.01
        assert river["width_m"] >= 4.0


def test_lake_body_is_above_the_sea_when_both_are_requested():
    spec = TerrainSpec(
        preset="island",
        size_m=900,
        relief_m=160,
        water_coverage=0.5,
        roughness=0.5,
        seed=771,
    )
    field = build_terrain(spec, WaterSpec(sea=True, river=True, lake=True), resolution=97)

    assert field.water_visible is True
    assert field.water_kind == "sea_and_lake"
    assert len(field.water_bodies) == 1
    lake = field.water_bodies[0]
    assert lake["kind"] == "lake"
    assert lake["level_m"] > field.water_level_m
    assert lake["radius_m"] > 0


def test_masks_follow_slope_and_elevation():
    spec = TerrainSpec(
        preset="mountains",
        size_m=900,
        relief_m=420,
        water_coverage=0.0,
        roughness=0.7,
        seed=31,
    )
    field = build_terrain(spec, WaterSpec(), resolution=97)
    n = field.resolution
    cell = field.size_m / (n - 1)
    scored = []
    for y in range(1, n - 1):
        for x in range(1, n - 1):
            index = y * n + x
            slope = math.hypot(
                (field.heights[index + 1] - field.heights[index - 1]) / (2 * cell),
                (field.heights[index + n] - field.heights[index - n]) / (2 * cell),
            )
            scored.append((slope, field.masks["rock"][index]))
    scored.sort(key=lambda item: item[0])
    low = scored[: len(scored) // 5]
    high = scored[-len(scored) // 5 :]
    assert sum(value for _, value in high) / len(high) > sum(value for _, value in low) / len(low)
    assert max(field.masks["snow"]) > 0
    assert max(field.masks["water"]) == 0
    assert field.masks["grass"] != field.masks["rock"]
    assert "curvature_mean" in field.hydrology["mask_summary"]
    assert "curvature_abs_mean" in field.hydrology["mask_summary"]


def test_all_masks_are_valid_u8_arrays():
    spec, water = _mountains()
    field = build_terrain(spec, water, resolution=65)
    assert set(field.masks) == set(MASK_NAMES)
    assert all(len(field.masks[name]) == 65 * 65 for name in MASK_NAMES)
    assert all(0 <= value <= 255 for name in MASK_NAMES for value in field.masks[name])


def test_export_zip_contains_heightmap_normal_map_masks_mesh_and_metadata():
    blueprint = EnvironmentBlueprint.model_validate(SAMPLE_BLUEPRINT)
    preview = build_preview(blueprint)
    project = {
        "id": "p_terrain",
        "name": "Terrain Export",
        "prompt": "export test",
        "preview": preview,
    }
    payload = export_terrain_zip(project)

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = set(archive.namelist())
        assert {
            "heightmap.png",
            "normal_map.png",
            "terrain.obj",
            "metadata.json",
        } <= names
        assert {f"masks/{name}.png" for name in MASK_NAMES} <= names

        heightmap = archive.read("heightmap.png")
        assert heightmap.startswith(b"\x89PNG\r\n\x1a\n")
        assert heightmap[24] == 16  # 16-bit grayscale

        normal_map = archive.read("normal_map.png")
        assert normal_map[24] == 8
        assert normal_map[25] == 2  # RGB

        obj = archive.read("terrain.obj").decode("utf-8")
        assert obj.startswith("# All Floors AI terrain mesh")
        resolution = preview["terrain"]["resolution"]
        assert obj.count("\nv ") == resolution * resolution
        assert obj.count("\nvt ") == resolution * resolution
        assert obj.count("\nvn ") == resolution * resolution
        assert obj.count("\nf ") == (resolution - 1) ** 2 * 2
        assert obj.split("\nf ", 1)[1].startswith(f"1/1/1 ")

        metadata = archive.read("metadata.json").decode("utf-8")
        assert '"engine": "p2w-terrain-v2"' in metadata
        assert '"triangles"' in metadata
        assert '"normal_map_space": "tangent (OpenGL, +Y up)"' in metadata
        assert '"uvs": "per-vertex, one UV set: u=+X, v=-Z"' in metadata


def _first_rgb_pixel(png: bytes) -> tuple[int, int, int]:
    offset = 8
    idat = b""
    while offset < len(png):
        length = struct.unpack(">I", png[offset : offset + 4])[0]
        tag = png[offset + 4 : offset + 8]
        data = png[offset + 8 : offset + 8 + length]
        if tag == b"IDAT":
            idat += data
        offset += 12 + length
    raw = zlib.decompress(idat)
    return raw[1], raw[2], raw[3]


def test_flat_normal_map_is_tangent_space():
    png = _normal_map_png([(0.0, 1.0, 0.0)] * 9, 3)
    assert _first_rgb_pixel(png) == (128, 128, 255)


def test_export_rejects_missing_or_short_masks():
    blueprint = EnvironmentBlueprint.model_validate(SAMPLE_BLUEPRINT)
    preview = build_preview(blueprint)
    project = {"id": "p_masks", "name": "Mask Check", "prompt": "mask check", "preview": preview}

    del preview["terrain"]["masks"]["rock"]
    with pytest.raises(ValueError, match="mask 'rock' is missing"):
        export_terrain_zip(project)

    preview = build_preview(blueprint)
    preview["terrain"]["masks"]["rock"] = base64.b64encode(b"\x00").decode("ascii")
    project = {"id": "p_masks", "name": "Mask Check", "prompt": "mask check", "preview": preview}
    with pytest.raises(ValueError, match="mask 'rock' has the wrong size"):
        export_terrain_zip(project)


def test_terrain_export_endpoint_serves_the_seeded_sample(client):
    projects = client.get("/api/projects").json()["projects"]
    sample = next(item for item in projects if item["has_preview"])

    response = client.get(f"/api/projects/{sample['id']}/terrain/export")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert "heightmap.png" in archive.namelist()
        assert "terrain.obj" in archive.namelist()


def test_masks_are_base64_encoded_in_the_preview():
    blueprint = EnvironmentBlueprint.model_validate(SAMPLE_BLUEPRINT)
    preview = build_preview(blueprint)
    terrain = preview["terrain"]
    assert terrain["mask_encoding"] == "u8-base64"
    for name in MASK_NAMES:
        raw = base64.b64decode(terrain["masks"][name])
        assert len(raw) == terrain["resolution"] ** 2
