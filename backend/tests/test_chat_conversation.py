import json


def events(response):
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_chat_stream_saves_conversation_and_object_changes(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    response = client.post(f"/api/projects/{project_id}/chat/stream", json={
        "message": "Add a modern building 10 feet tall with white walls."
    })
    assert response.status_code == 200
    stream = events(response)
    assert any(event["event"] == "stage" for event in stream)
    assert stream[-1]["event"] == "result"
    change = stream[-1]["changes"][0]
    assert change["type"] == "add_object"
    saved = client.get(f"/api/projects/{project_id}").json()
    turn = saved["chat_messages"][-1]
    assert turn["message"].startswith("Add a modern building")
    assert turn["changes"][0]["object_id"] == change["object_id"]
    assert any(obj["id"] == change["object_id"] for obj in saved["preview"]["objects"])


def test_chat_stream_saves_edit_errors_without_changing_scene(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    response = client.post(f"/api/projects/{project_id}/chat/stream", json={
        "message": "Move the selected object", "selected_object_id": "missing"
    })
    stream = events(response)
    assert stream[-1]["event"] == "error"
    saved = client.get(f"/api/projects/{project_id}").json()
    assert saved["chat_messages"][-1]["error"] is True
    assert "isn't in this world any more" in saved["chat_messages"][-1]["reply"]


def test_first_chat_message_generates_and_saves_a_world(client):
    project_id = client.post("/api/projects", json={}).json()["id"]
    response = client.post(f"/api/projects/{project_id}/chat/stream", json={
        "message": "Create a coastal town with buildings, trees and a river."
    })
    stream = events(response)
    assert stream[-1]["event"] == "result"
    saved = client.get(f"/api/projects/{project_id}").json()
    assert saved["preview"]["stats"]["object_count"] > 0
    assert saved["chat_messages"][0]["message"].startswith("Create a coastal town")


def test_follow_up_can_refer_to_the_last_changed_object(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    endpoint = f"/api/projects/{project_id}/chat/stream"
    first = events(client.post(endpoint, json={"message": "Add a modern building 10 feet tall with white walls."}))[-1]
    object_id = first["changes"][0]["object_id"]
    before = next(obj for obj in first["project"]["preview"]["objects"] if obj["id"] == object_id)
    second = events(client.post(endpoint, json={"message": "Make it twice as tall."}))[-1]
    after = next(obj for obj in second["project"]["preview"]["objects"] if obj["id"] == object_id)
    assert after["size"][1] == before["size"][1] * 2
    assert len(second["project"]["chat_messages"]) == 2
