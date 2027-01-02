"""What a joined world has to be like, whatever lands meet: nothing cut, buried, floating or doubled (#355)."""

import base64
import json
import math
from itertools import pairwise

import pytest

from app.engines.blockout import build_preview
from app.engines.cut import cut
from app.engines.join import Floor, join
from app.engines.rivers import height_at
from app.engines.seam import Place
from app.schemas import EnvironmentBlueprint

HOUSES = {"count": 5, "style": "residential", "min_height_m": 6, "max_height_m": 9, "footprint_m": 9}
ROADS = {"network": "organic", "main_roads": 1, "width_m": 5}


def world(preset, size, seed, theme="natural", relief=25, water=None, houses=0, trees=40, resolution=65):
    blueprint = EnvironmentBlueprint.model_validate({
        "name": f"{preset} {seed}", "theme": theme,
        "terrain": {"preset": preset, "size_m": size, "relief_m": relief, "seed": seed,
                    "water_coverage": 0.25 if water else 0},
        "water": water or {}, "buildings": HOUSES | {"count": houses},
        "roads": ROADS if houses else {"network": "none", "main_roads": 0}, "vegetation": {"count": trees},
    })
    return build_preview(blueprint, resolution=resolution)


# A master, a floor, and how the floor is turned.
PAIRS = {
    "a village in green hills": (("hills", 420, 11), {}, ("flat", 160, 5), {"houses": 5, "relief": 8}, 1),
    "a canyon with a river in green hills": (("hills", 420, 12), {}, ("canyon", 180, 7),
                                             {"relief": 45, "water": {"river": True, "river_count": 1}}, 0),
    "mountains by the sea": (("coastal", 420, 4), {"water": {"sea": True}, "theme": "coastal"},
                             ("mountains", 180, 3), {"relief": 70}, 2),
    "a lake on high ground": (("plateau", 420, 8), {}, ("valley", 180, 9),
                              {"relief": 12, "water": {"lake": True}}, 0),
    "a shore in a valley": (("valley", 420, 6), {"water": {"river": True, "river_count": 1}},
                            ("coastal", 180, 2), {"relief": 15, "water": {"sea": True}, "theme": "coastal"}, 3),
}


@pytest.fixture(scope="module", params=PAIRS, ids=lambda name: name.replace(" ", "_"))
def joined(request):
    (land, more, floor, extra, turn) = PAIRS[request.param]
    master, own = world(*land, **more), world(*floor, **extra)
    place = Place(-60.0, 50.0, float(floor[1]), turn)
    before = json.dumps(master)
    result = join(master, [Floor(1, "Floor", place, own)])
    assert json.dumps(master) == before, "the master that came in was changed"
    return master, own, place, result


def ground(scene, x, z):
    terrain = scene["terrain"]
    return height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], x, z)


def test_the_land_is_the_floors_inside_and_the_masters_outside(joined):
    master, own, place, result = joined
    half = place.size_m / 2
    ups = []
    for i in range(-4, 5):
        for j in range(-4, 5):
            x, z = i * half * 0.12, j * half * 0.12
            at = place.out(x, z)
            # The bed of a river runs on through the floor, so it may lie lower than it did.
            if all(math.dist(at, point[::2]) > 20 for river in result["rivers"] for point in river["points"]):
                ups.append(ground(result, *at) - ground(own, x, z))
    assert len(ups) > 30
    # Lifted or lowered as one piece. The steep sides of a small canyon take some of its middle to come down on.
    ups.sort()
    middle = ups[len(ups) // 2]
    assert sum(abs(up - middle) < 0.6 for up in ups) >= len(ups) * 0.6
    changed = 0
    for k in range(400):
        x, z = (k % 20 / 19 - 0.5) * 400, (k // 20 / 19 - 0.5) * 400
        if max(abs(x - place.x), abs(z - place.z)) > half + 95:
            changed += abs(ground(result, x, z) - ground(master, x, z)) > 0.3
    assert changed <= 8


def test_no_wall_stands_where_the_lands_meet(joined):
    master, own, place, result = joined
    half, cell = place.size_m / 2, 2.0

    def steepest(scene, points):
        return max(abs(ground(scene, x + dx, z + dz) - ground(scene, x, z)) / cell
                   for x, z in points for dx, dz in ((cell, 0), (0, cell)))

    edge = [place.out(u, side * v) if way else place.out(side * v, u)
            for way in (0, 1) for side in (-1, 1) for v in (half - 20, half - 8, half, half + 8, half + 20)
            for u in range(int(-half), int(half), 5)]
    inner = [(i * half * 0.09, j * half * 0.09) for i in range(-9, 10) for j in range(-9, 10)]
    outer = [(i * 19.0, j * 19.0) for i in range(-10, 10) for j in range(-10, 10)]
    natural = max(steepest(own, inner), steepest(master, outer))
    assert steepest(result, edge) < max(1.6, natural * 1.5)


def test_everything_stands_on_the_ground_and_nothing_is_there_twice(joined):
    _master, _own, _place, result = joined
    objects = result["objects"]
    assert len({obj["id"] for obj in objects}) == len(objects)
    for obj in objects:
        x, y, z = obj["position"]
        allowed = 1.5 if obj["kind"] == "building" else 0.8
        assert abs(y - ground(result, x, z)) < allowed, (obj["label"], y - ground(result, x, z))
    houses = [obj for obj in objects if obj["kind"] == "building"]
    for obj in objects:
        if obj["kind"] == "tree":
            assert all(math.dist(obj["position"][::2], house["position"][::2]) > min(house["size"][::2]) / 2
                       for house in houses)


def test_water_runs_downhill_and_nothing_stands_in_it(joined):
    _master, _own, _place, result = joined
    for river in result["rivers"]:
        heights = [point[1] for point in river["points"]]
        assert all(after <= before + 0.05 for before, after in pairwise(heights))
    for obj in result["objects"]:
        if obj["kind"] not in ("building", "tree"):
            continue
        for river in result["rivers"]:
            widths = river.get("widths_m") or [river["width_m"]] * len(river["points"])
            assert all(math.dist(obj["position"][::2], point[::2]) > width / 2 - 0.5
                       for point, width in zip(river["points"], widths, strict=True)), obj["label"]


def test_no_river_runs_on_top_of_a_wall(joined):
    _, _, _, result = joined
    for river in result["rivers"]:
        points, widths = river["points"], river.get("widths_m") or [river["width_m"]] * len(river["points"])
        for before, (x, level, z), after, width in zip(points, points[1:], points[2:], widths[1:], strict=False):
            dx, dz = after[0] - before[0], after[2] - before[2]
            length = math.hypot(dx, dz) or 1.0
            for side in (-1, 1):
                away = side * (width / 2 + 14)
                beside = ground(result, x - dz / length * away, z + dx / length * away)
                assert beside > level - 3.2, f"the land falls {level - beside:.1f} m beside {river['id']}"


def test_roads_that_meet_are_at_one_height(joined):
    _, _, _, result = joined
    roads = result["roads"]
    for one in roads:
        for other in roads:
            if one is other:
                continue
            for x, y, z in one["points"]:
                for px, py, pz in other["points"]:
                    if math.hypot(px - x, pz - z) < 2.5:
                        assert abs(py - y) < 0.9, f"{one['id']} lies {abs(py - y):.1f} m over {other['id']}"


def test_the_result_is_the_same_every_time(joined):
    master, own, place, result = joined
    again = join(json.loads(json.dumps(master)), [Floor(1, "Floor", place, json.loads(json.dumps(own)))])
    assert again["terrain"]["heights"] == result["terrain"]["heights"]
    assert again["objects"] == result["objects"]


def test_a_piece_cut_from_the_land_and_put_back_changes_nothing_you_would_see():
    master = world("hills", 420, 11, houses=5)
    place = Place(40.0, -30.0, 180.0, 0)
    back = join(master, [Floor(1, "Piece", place, cut(master, place))])
    assert len(back["objects"]) == len(master["objects"])
    off = [abs(ground(back, x, z) - ground(master, x, z)) for x in range(-200, 201, 10) for z in range(-200, 201, 10)]
    assert max(off) < 0.6 and sorted(off)[len(off) // 2] < 0.05


@pytest.mark.parametrize("snowy_floor", [True, False])
def test_snow_thins_out_in_patches_instead_of_ending_in_a_line(snowy_floor):
    master, floor = world("hills", 600, 5), world("hills", 300, 6)
    snowy = floor if snowy_floor else master
    for scene in (master, floor):
        size = scene["terrain"]["resolution"] ** 2
        scene["terrain"]["masks"]["snow"] = base64.b64encode(bytes([255 if scene is snowy else 0]) * size).decode()
    result = join(master, [Floor(1, "Floor", Place(0.0, 0.0, 300.0, 0), floor)])["terrain"]
    n, snow = result["resolution"], base64.b64decode(result["masks"]["snow"])
    rings = {}
    for row in range(n):
        for column in range(n):
            x, z = ((at / (n - 1) - 0.5) * result["size_m"] for at in (column, row))
            inside = 150 - max(abs(x), abs(z))
            rings.setdefault(int((inside if snowy_floor else -inside) // 30), []).append(snow[row * n + column] / 255)
    shares = {ring: sum(values) / len(values) for ring, values in rings.items()}
    far, deep = shares[-5], shares[4]
    assert far == 0 and deep > 0.97
    assert all(shares[ring] <= shares[ring + 1] + 0.01 for ring in range(-5, 4)), shares
    mixed = [ring for ring, share in shares.items() if 0.1 < share < 0.9]
    assert mixed, shares
    assert all(min(rings[ring]) < 0.1 and max(rings[ring]) > 0.9 for ring in mixed), "the snow has no patches"


def test_the_land_rises_to_a_mountain_in_hills_with_woods_and_stays_flat_around_a_village():
    land = world("hills", 640, 21, resolution=97, relief=18, trees=60)
    mountain = world("mountains", 260, 5, relief=170, resolution=65)
    village = world("flat", 260, 6, relief=8, houses=4)
    place = Place(0.0, 0.0, 260.0)

    def risen(result, far):
        spots = [(math.cos(k / 9) * far, math.sin(k / 9) * far) for k in range(56)]
        return sum(ground(result, x, z) - ground(land, x, z) for x, z in spots) / len(spots)

    high, low = (join(land, [Floor(1, "Floor", place, floor)]) for floor in (mountain, village))
    assert risen(high, 175) > risen(high, 215) > 0.5
    assert risen(high, 175) > 2.5
    assert abs(risen(low, 175)) < 1.5
    woods = [obj for obj in high["objects"] if obj["id"].startswith("f1_wood_")]
    assert len(woods) > 15
    assert not [obj for obj in low["objects"] if obj["id"].startswith("f1_wood_")]
