"""The API refuses requests addressed to any host but this PC (DNS rebinding, #14)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.security import LOCAL_HOSTS, host_name


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("127.0.0.1:8000", "127.0.0.1"),
        ("localhost", "localhost"),
        ("LocalHost:5173", "localhost"),
        ("[::1]:8000", "::1"),
        ("[::1]", "::1"),
        ("attacker.example:8000", "attacker.example"),
        ("", ""),
        ("[::1", ""),
    ],
)
def test_host_name_drops_port_and_brackets(header: str, expected: str) -> None:
    assert host_name(header) == expected


def test_the_app_answers_only_to_local_host_names_by_default() -> None:
    assert LOCAL_HOSTS == ("127.0.0.1", "localhost", "::1")


@pytest.mark.parametrize("host", ["127.0.0.1:8000", "localhost:5173", "[::1]:8000", "localhost"])
def test_local_hosts_are_answered(settings: Settings, host: str) -> None:
    with TestClient(create_app(settings)) as client:
        response = client.get("/api/health", headers={"host": host})
    assert response.status_code == 200


@pytest.mark.parametrize(
    "host", ["attacker.example", "attacker.example:8000", "127.0.0.1.attacker.example", "192.168.1.20:8000"]
)
def test_other_hosts_get_400_and_never_reach_a_route(settings: Settings, host: str) -> None:
    with TestClient(create_app(settings)) as client:
        for method, path in [("GET", "/api/projects"), ("DELETE", "/api/projects/p_missing"), ("GET", "/")]:
            response = client.request(method, path, headers={"host": host})
            assert response.status_code == 400, (method, path, response.status_code)
            assert "Invalid Host header" in response.text


def test_the_test_client_host_comes_from_settings(settings: Settings) -> None:
    assert "testserver" in settings.allowed_hosts
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/health").status_code == 200
    narrowed = Settings(**{**settings.__dict__, "allowed_hosts": ("127.0.0.1",)})
    with TestClient(create_app(narrowed)) as client:
        assert client.get("/api/health").status_code == 400
