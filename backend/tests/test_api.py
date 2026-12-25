import json

PROMPT = "Generate a misty pine island with a river, a lake, 6 buildings and 120 trees."


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_system_reports_local_capabilities(client):
    response = client.get("/api/system")
    assert response.status_code == 200
    data = response.json()
    assert data["app"]["name"] == "All Floors AI"
    assert data["app"]["local_only"] is True
    assert data["model"]["local"] is True
    assert data["capabilities"]["local_llm"] is False
    assert data["capabilities"]["heuristic_fallback"] is True
    assert "hardware" in data


def test_sample_project_is_seeded_with_a_preview(client):
    response = client.get("/api/projects")
    assert response.status_code == 200
    projects = response.json()["projects"]
    assert len(projects) == 1
    assert projects[0]["has_preview"] is True
    assert projects[0]["object_count"] > 20

    project = client.get(f"/api/projects/{projects[0]['id']}").json()
    assert project["blueprint"]["name"] == "First Light Valley"
    assert project["preview"]["stats"]["object_count"] > 20
    assert project["engine"]["ai"] is False
    assert project["engine"]["provider"] == "bundled"
    assert project["validation"]["ok"] is True


def test_generation_without_model_uses_labelled_heuristic(client):
    created = client.post("/api/projects", json={"name": "Test Run"}).json()
    response = client.post(
        f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}
    )
    assert response.status_code == 200
    project = response.json()

    assert project["engine"]["kind"] == "heuristic"
    assert project["engine"]["ai"] is False
    assert project["engine"]["fallback_reason"]
    assert project["blueprint"]["terrain"]["preset"] == "island"
    assert project["blueprint"]["water"]["lake"] is True
    assert project["preview"]["stats"]["object_count"] > 0
    assert project["validation"]["ok"] is True

    tasks = project["plan"]["tasks"]
    assert any(task["status"] == "done" for task in tasks)
    assert any(task["status"] == "deferred" for task in tasks)
    assert project["plan"]["summary"]["executed"] == 10
    assert project["preview"]["total_ms"] >= 0


def test_generation_is_reproducible_for_the_same_prompt(client):
    created = client.post("/api/projects", json={"name": "Repro"}).json()
    first = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}).json()
    second = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}).json()
    assert first["preview"]["terrain"]["heights"] == second["preview"]["terrain"]["heights"]
    assert json.dumps(first["preview"]["objects"], sort_keys=True) == json.dumps(
        second["preview"]["objects"], sort_keys=True
    )


def test_streaming_generation_emits_stages_and_result(client):
    created = client.post("/api/projects", json={"name": "Stream"}).json()
    with client.stream(
        "POST", f"/api/projects/{created['id']}/blueprint/stream", json={"prompt": PROMPT}
    ) as response:
        assert response.status_code == 200
        body = "".join(response.iter_text())
    assert "event: stage" in body
    assert "event: result" in body
    result_event = [
        line for line in body.split("\n\n") if "event: result" in line
    ][-1]
    payload = json.loads(result_event.split("data:", 1)[1])
    assert payload["project"]["preview"]["stats"]["object_count"] > 0


def test_generation_history_is_recorded(client):
    created = client.post("/api/projects", json={"name": "History"}).json()
    first = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}).json()
    second = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}).json()

    assert len(first["history"]) == 1
    assert len(second["history"]) == 2
    assert second["history"][0]["prompt"] == PROMPT
    assert second["history"][-1]["name"] == second["blueprint"]["name"]
    assert second["history"][-1]["objects"] == second["preview"]["stats"]["object_count"]

    rebuilt = client.post(f"/api/projects/{created['id']}/rebuild").json()
    assert len(rebuilt["history"]) == 2


def test_short_prompt_is_rejected(client):
    created = client.post("/api/projects", json={"name": "Short"}).json()
    response = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": "hi"})
    assert response.status_code == 400
    assert "few words" in response.json()["detail"]


def test_rebuild_keeps_blueprint_and_regenerates_preview(client):
    created = client.post("/api/projects", json={"name": "Rebuild"}).json()
    first = client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT}).json()
    rebuilt = client.post(f"/api/projects/{created['id']}/rebuild").json()
    assert rebuilt["blueprint"] == first["blueprint"]
    assert rebuilt["preview"]["stats"]["object_count"] == first["preview"]["stats"]["object_count"]


def test_export_and_delete(client):
    created = client.post("/api/projects", json={"name": "Export Me"}).json()
    client.post(f"/api/projects/{created['id']}/blueprint", json={"prompt": PROMPT})
    exported = client.get(f"/api/projects/{created['id']}/export")
    assert exported.status_code == 200
    assert "attachment" in exported.headers["content-disposition"]
    payload = json.loads(exported.text)
    assert payload["id"] == created["id"]

    deleted = client.delete(f"/api/projects/{created['id']}")
    assert deleted.status_code == 200
    assert client.get(f"/api/projects/{created['id']}").status_code == 404
    assert client.get(f"/api/projects/{created['id']}/export").status_code == 404


def test_unknown_project_returns_404(client):
    assert client.get("/api/projects/missing").status_code == 404
    assert client.post("/api/projects/missing/blueprint", json={"prompt": PROMPT}).status_code == 404
    assert client.get("/api/projects/missing/objects/any/asset").status_code == 404


def test_asset_export_does_not_block_the_event_loop(client, monkeypatch):
    import asyncio

    import app.api as api_module

    projects = client.get("/api/projects").json()["projects"]
    project = client.get(f"/api/projects/{projects[0]['id']}").json()
    building = next(obj for obj in project["preview"]["objects"] if obj["kind"] == "building")
    real_export = api_module.export_object_zip
    seen: dict[str, bool] = {}

    def wrapped(project_data, object_id):
        try:
            asyncio.get_running_loop()
            seen["in_event_loop"] = True
        except RuntimeError:
            seen["in_event_loop"] = False
        return real_export(project_data, object_id)

    monkeypatch.setattr(api_module, "export_object_zip", wrapped)
    response = client.get(f"/api/projects/{project['id']}/objects/{building['id']}/asset")
    assert response.status_code == 200
    assert seen == {"in_event_loop": False}


def test_terrain_export_does_not_block_the_event_loop(client, monkeypatch):
    import asyncio

    import app.api as api_module

    projects = client.get("/api/projects").json()["projects"]
    real_export = api_module.export_terrain_zip
    seen: dict[str, bool] = {}

    def wrapped(project_data):
        try:
            asyncio.get_running_loop()
            seen["in_event_loop"] = True
        except RuntimeError:
            seen["in_event_loop"] = False
        return real_export(project_data)

    monkeypatch.setattr(api_module, "export_terrain_zip", wrapped)
    response = client.get(f"/api/projects/{projects[0]['id']}/terrain/export")
    assert response.status_code == 200
    assert response.content[:2] == b"PK"
    assert seen == {"in_event_loop": False}
