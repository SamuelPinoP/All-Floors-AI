from __future__ import annotations

import pytest

from app.config import default_settings
from app.units import UnitParseError, parse_footprint, parse_length


@pytest.mark.parametrize(
    ("phrase", "expected"),
    [
        ("10 ft", 3.048),
        ("10 feet", 3.048),
        ("10 foot", 3.048),
        ("10'", 3.048),
        ("10′", 3.048),
        ("10 ft tall", 3.048),
        ("10 feet tall", 3.048),
        ("50 m wide", 50),
        ("50 meters", 50),
        ("50 metres", 50),
        ("50m", 50),
        ("250 cm", 2.5),
        ("25 centimeters", 0.25),
        ("25 centimetres", 0.25),
        ("1.2 km", 1200),
        ("1 kilometer", 1000),
        ("3 stories", 9),
        ("3 floors", 9),
        ("one story", 3),
        ("two floors", 6),
        ("1.5 stories", 4.5),
        ("height of 12 feet", 3.6576),
        ("width is 2.5 m", 2.5),
        ("2", 2),
        ("0.5 metres high", 0.5),
    ],
)
def test_length_phrases_convert_to_metres(phrase, expected):
    assert parse_length(phrase) == pytest.approx(expected)


@pytest.mark.parametrize(
    "phrase",
    [
        "12 inches",
        "ten feet and one inch",
        "10 ft by 20 ft",
        "many floors",
        "",
        "NaN m",
        "10 feet tall with white walls",
        "10ft / 3m",
        "1e308 km",
    ],
)
def test_ambiguous_or_unsupported_lengths_are_rejected(phrase):
    with pytest.raises(UnitParseError):
        parse_length(phrase)


def test_story_conversion_that_overflows_is_rejected():
    with pytest.raises(UnitParseError, match="finite"):
        parse_length("2 floors", story_height_m=1e308)


@pytest.mark.parametrize(
    ("phrase", "expected"),
    [
        ("20 by 30 ft", (6.096, 9.144)),
        ("20 ft by 30 ft", (6.096, 9.144)),
        ("20 m x 30 m", (20, 30)),
        ("20 by 30", (20, 30)),
        ("footprint of 20 by 30 cm", (0.2, 0.3)),
        ("20 by 30 ft footprints", (6.096, 9.144)),
        ("20 ft by 30 cm", (6.096, 0.3)),
        ([20, 30], (20, 30)),
        ("10 feet", (3.048, 3.048)),
    ],
)
def test_footprints_convert_each_dimension(phrase, expected):
    assert parse_footprint(phrase) == pytest.approx(expected)


def test_story_height_is_configurable():
    assert parse_length("3 stories", story_height_m=2.8) == pytest.approx(8.4)
    assert parse_footprint("2 by 3 floors", story_height_m=2.8) == pytest.approx((5.6, 8.4))


def test_story_height_setting_can_be_overridden(monkeypatch, tmp_path):
    monkeypatch.setenv("P2W_STORY_HEIGHT_M", "2.8")
    assert default_settings(root=tmp_path).story_height_m == pytest.approx(2.8)


def test_invalid_story_height_setting_is_rejected(monkeypatch, tmp_path):
    monkeypatch.setenv("P2W_STORY_HEIGHT_M", "0")
    with pytest.raises(ValueError, match="P2W_STORY_HEIGHT_M"):
        default_settings(root=tmp_path)
