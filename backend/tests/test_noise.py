from app.engines.noise import fbm, ridged, value_noise


def test_noise_is_deterministic():
    a = [value_noise(x * 0.37, 1.2, 7) for x in range(20)]
    b = [value_noise(x * 0.37, 1.2, 7) for x in range(20)]
    assert a == b


def test_noise_differs_by_seed():
    assert value_noise(1.3, 2.7, 1) != value_noise(1.3, 2.7, 2)


def test_noise_stays_in_range():
    values = [value_noise(x * 0.11, y * 0.19, 42) for x in range(50) for y in range(50)]
    assert min(values) >= -1.0
    assert max(values) <= 1.0


def test_fbm_is_bounded_and_detailed():
    values = [fbm(x * 0.21, y * 0.31, 3, octaves=5) for x in range(30) for y in range(30)]
    assert min(values) >= -1.0
    assert max(values) <= 1.0
    assert max(values) - min(values) > 0.2


def test_ridged_is_positive():
    values = [ridged(x * 0.17, y * 0.29, 9) for x in range(20) for y in range(20)]
    assert min(values) >= 0.0
    assert max(values) <= 1.0
