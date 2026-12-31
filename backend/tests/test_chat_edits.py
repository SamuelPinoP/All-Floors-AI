from __future__ import annotations

import json
from dataclasses import replace
from typing import Any

import pytest

from app import sample
from app.llm.client import ModelOutOfRoom, ModelStatus
from app.llm.edit_prompts import normalize_chat_proposal
from app.services import quick_chat
from app.services.replies import TOO_MUCH
from neon_harbor import NEON_HARBOR


class FakeEditModel:
    def __init__(self, replies: list[str | tuple[str, str] | Exception]):
        self.replies = list(replies)
        self.messages: list[list[dict[str, str]]] = []
        self.schemas: list[dict[str, Any] | None] = []

    async def ensure_ready(self, progress=None) -> ModelStatus:
        return ModelStatus(
            state="ready",
            message="Ready.",
            model="Qwen3-VL fake",
            configured=True,
            managed=True,
            load_ms=1200,
        )

    async def complete(
        self,
        messages: list[dict[str, str]],
        *,
        seed: int = 0,
        max_tokens: int = 1800,
        temperature: float = 0.2,
        response_schema: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self.messages.append(messages)
        self.schemas.append(response_schema)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        text, reason = reply if isinstance(reply, tuple) else (reply, "stop")
        return {
            "text": text,
            "model": "Qwen3-VL fake",
            "finish_reason": reason,
            "prompt_tokens": 320,
            "completion_tokens": 41,
            "duration_ms": 850,
            "tokens_per_second": 48.2,
        }


def _prepare_model(client, tmp_path, replies: list[str | tuple[str, str] | Exception]) -> FakeEditModel:
    settings = client.app.state.settings
    settings.llama_server.parent.mkdir(parents=True, exist_ok=True)
    settings.llama_server.write_bytes(b"fake llama server")
    settings.model_path.parent.mkdir(parents=True, exist_ok=True)
    settings.model_path.write_bytes(b"fake model")
    manager = FakeEditModel(replies)
    client.app.state.generation.manager = manager
    return manager


@pytest.fixture(autouse=True)
def _start_in_a_city(monkeypatch):
    """These edits need streets, signs and few enough trees to remove in one go."""
    monkeypatch.setattr(sample, "SAMPLE_BLUEPRINT", NEON_HARBOR)


def _sample(client) -> dict[str, Any]:
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    return client.get(f"/api/projects/{project_id}").json()


def test_single_add_keeps_explicit_color_on_the_new_object(client, tmp_path):
    project = _sample(client)
    existing = next(obj for obj in project["preview"]["objects"] if obj["kind"] == "building")
    _prepare_model(client, tmp_path, [json.dumps({"commands": [
        {"type": "add_object", "kind": "tree", "label": "Pine", "position": [0, 0, 0],
         "size": [2, 4, 2], "species": "pine"},
        {"type": "update_object", "object_id": existing["id"], "color": "#ff0000"},
    ]})])
    response = client.post(f"/api/projects/{project['id']}/chat/edits",
                           json={"message": "Place one pine tree 4 metres tall, colored red (#ff0000)."})
    assert response.status_code == 200
    result = response.json()
    objects = result["project"]["preview"]["objects"]
    assert next(obj for obj in objects if obj["label"] == "Pine")["color"] == "#ff0000"
    assert next(obj for obj in objects if obj["id"] == existing["id"])["color"] == existing["color"]
    assert len(result["changes"]) == 1
    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["normalizations"]
    assert result["reply"] == "Added a pine."


def test_single_prop_height_gets_a_default_footprint(client, tmp_path):
    project = _sample(client)
    _prepare_model(client, tmp_path, [json.dumps({"commands": [
        {"type": "add_object", "kind": "bench", "label": "Garden bench", "position": [0, 0, 0],
         "height": "1.2 m", "color": "#ffffff"},
    ]})])
    response = client.post(f"/api/projects/{project['id']}/chat/edits",
                           json={"message": "Add one bench, 1.2 metres tall, in white (#ffffff)."})
    assert response.status_code == 200
    result = response.json()
    bench = next(obj for obj in result["project"]["preview"]["objects"] if obj["label"] == "Garden bench")
    assert bench["prop_kind"] == "bench"
    assert bench["size"][1] == 1.2
    assert bench["color"] == "#ffffff"
    assert result["engine"]["kind"] == "llm"


def test_compound_or_multicolor_requests_are_not_rewritten():
    proposal = {"commands": [
        {"type": "add_object", "kind": "bench", "color": "#ffffff"},
        {"type": "update_object", "object_id": "existing", "color": "#ff0000"},
    ]}
    for message in (
        "Add a white bench (#ffffff) and paint the existing tree red (#ff0000).",
        "Add a white bench (#ffffff). Change the tree to white (#ffffff).",
    ):
        normalized, notes = normalize_chat_proposal(message, proposal)
        assert normalized == proposal
        assert notes == []




def test_chat_edit_uses_schema_and_reports_model_usage(client, tmp_path):
    project = _sample(client)
    manager = _prepare_model(
        client,
        tmp_path,
        [
            json.dumps(
                {
                    "commands": [
                        {
                            "type": "add_object",
                            "kind": "building",
                            "label": "White modern studio",
                            "position": [0, 0, 0],
                            "height": "10 feet",
                            "footprint": "20 by 30 ft",
                            "style": "modern",
                            "color": "#ffffff",
                        }
                    ]
                }
            )
        ],
    )

    response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={"message": "Add a modern building 10 feet tall with white walls."},
    )

    assert response.status_code == 200
    result = response.json()
    building = next(
        obj for obj in result["project"]["preview"]["objects"]
        if obj["label"] == "White modern studio"
    )
    assert building["size"] == [6.096, 3.048, 9.144]
    assert building["asset"]["params"]["style"] == "modern"
    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["completion_tokens"] == 41
    assert result["engine"]["duration_ms"] == 850
    assert result["reply"] == "Added a white modern studio."
    assert manager.schemas[0] is not None
    assert manager.schemas[0]["properties"]["commands"]["type"] == "array"
    encoded_schema = json.dumps(manager.schemas[0])
    assert '"$ref"' not in encoded_schema
    assert '"prefixItems"' not in encoded_schema
    summary_json = manager.messages[0][1]["content"].split(
        "Compact scene summary (JSON data):\n", 1
    )[1].split("\n\n", 1)[0]
    summary = json.loads(summary_json)
    assert summary["rivers"]
    assert summary["rivers"][0]["centerline_xz"]
    assert "Add a modern building 10 feet tall" in manager.messages[0][1]["content"]


def test_empty_model_proposal_gets_one_repair_for_an_explicit_edit(client, tmp_path, monkeypatch):
    monkeypatch.setattr(quick_chat, "read", lambda *_: None)  # The rules read this one first. Here the model does.
    project = _sample(client)
    manager = _prepare_model(client, tmp_path, [
        '{"commands":[]}',
        '{"commands":[{"type":"set_lighting","time_of_day":"dusk"}]}',
    ])
    response = client.post(f"/api/projects/{project['id']}/chat/edits",
                           json={"message": "Set the time of day to dusk."})
    assert response.status_code == 200
    result = response.json()
    assert result["project"]["blueprint"]["lighting"]["time_of_day"] == "dusk"
    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["attempts"] == 2
    assert "empty" in manager.messages[1][1]["content"].lower()


def test_invalid_model_commands_get_one_repair_before_any_scene_change(client, tmp_path):
    project = _sample(client)
    building = next(
        obj for obj in project["preview"]["objects"] if obj["kind"] == "building"
    )
    manager = _prepare_model(
        client,
        tmp_path,
        [
            json.dumps(
                {"commands": [{"type": "update_object", "object_id": "missing", "height": "5 m"}]}
            ),
            json.dumps(
                {
                    "commands": [
                        {
                            "type": "update_object",
                            "object_id": building["id"],
                            "height": "5 m",
                        }
                    ]
                }
            ),
        ],
    )

    response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={"message": "Make the first building five metres tall."},
    )

    assert response.status_code == 200
    result = response.json()
    changed = next(
        obj for obj in result["project"]["preview"]["objects"]
        if obj["id"] == building["id"]
    )
    assert changed["size"][1] == 5
    assert result["engine"]["attempts"] == 2
    assert result["engine"]["prompt_tokens"] == 640
    assert result["engine"]["completion_tokens"] == 82
    assert len(manager.messages) == 2
    assert "validation feedback" in manager.messages[1][1]["content"].lower()


def test_invalid_model_reply_uses_labelled_simple_command_fallback(client, tmp_path):
    project = _sample(client)
    manager = _prepare_model(client, tmp_path, ["not json", "still not json"])

    response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={"message": "Add a modern building 10 feet tall with white walls."},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["engine"]["kind"] == "heuristic"
    assert result["engine"]["ai"] is False
    assert result["engine"]["attempts"] == 2
    assert result["engine"]["completion_tokens"] == 82
    assert result["reply"] == "Added a modern building."
    assert any(
        obj["label"] == "Modern building"
        for obj in result["project"]["preview"]["objects"]
    )
    assert len(manager.messages) == 2


def test_invalid_model_commands_and_unrecognized_fallback_do_not_change_scene(client, tmp_path):
    project = _sample(client)
    manager = _prepare_model(
        client,
        tmp_path,
        [
            json.dumps({"commands": [{"type": "delete_objects", "object_ids": ["missing"]}]}),
            json.dumps({"commands": [{"type": "delete_objects", "object_ids": ["also-missing"]}]}),
        ],
    )

    response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={"message": "Make the moon brighter than the sun."},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["project"]["scene_edits"] == project["scene_edits"]
    assert result["project"]["preview"]["stats"] == project["preview"]["stats"]
    assert result["project"]["preview"]["objects"] == project["preview"]["objects"]
    assert result["changes"] == []
    assert result["reply"].startswith("I couldn't turn that into a change, so nothing changed. Try ")
    assert result["engine"]["kind"] == "heuristic"
    assert len(manager.messages) == 2


CUT = ('{"commands":[{"type":"update_object","object_id":', "length")


def test_an_answer_that_was_cut_short_is_asked_for_in_fewer_commands(client, tmp_path):
    project = _sample(client)
    good = json.dumps({"commands": [{"type": "set_lighting", "time_of_day": "dawn"}]})
    manager = _prepare_model(client, tmp_path, [CUT, good])
    result = client.post(f"/api/projects/{project['id']}/chat/edits",
                         json={"message": "I'd like the very first light of the day"}).json()
    assert result["engine"]["kind"] == "llm" and result["changes"]
    assert "cut off. Use fewer commands" in manager.messages[1][1]["content"]


@pytest.mark.parametrize("replies", [[CUT, CUT], [ModelOutOfRoom("The request is longer than the memory.")]])
def test_what_does_not_fit_is_said_and_changes_nothing(client, tmp_path, replies):
    project = _sample(client)
    _prepare_model(client, tmp_path, replies)
    result = client.post(f"/api/projects/{project['id']}/chat/edits",
                         json={"message": "Give every single thing here a hue that suits its age"}).json()
    assert not result["changes"]
    assert result["reply"] == TOO_MUCH
    assert result["project"]["preview"]["objects"] == project["preview"]["objects"]


def test_a_request_without_room_for_an_answer_is_not_sent(client, tmp_path):
    project = _sample(client)
    client.app.state.generation.settings = replace(client.app.state.settings, llama_ctx=3000)
    manager = _prepare_model(client, tmp_path, [])
    result = client.post(f"/api/projects/{project['id']}/chat/edits",
                         json={"message": "Give every single thing here a hue that suits its age"}).json()
    assert result["reply"] == TOO_MUCH and not manager.messages


def test_deterministic_fallback_resolves_selected_object_with_punctuation(client, tmp_path, monkeypatch):
    monkeypatch.setattr(quick_chat, "read", lambda *_: None)  # The rules read these first. Here the model fails first.
    project = _sample(client)
    building = next(
        obj for obj in project["preview"]["objects"] if obj["kind"] == "building"
    )
    tree = next(obj for obj in project["preview"]["objects"] if obj["kind"] == "tree")
    manager = _prepare_model(
        client,
        tmp_path,
        ["not json", "still not json", "not json", "still not json"],
    )

    color_response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={
            "message": "Make the selected building blue!",
            "selected_object_id": building["id"],
        },
    )
    assert color_response.status_code == 200
    colored = next(
        obj for obj in color_response.json()["project"]["preview"]["objects"]
        if obj["id"] == building["id"]
    )
    assert colored["color"] == "#3978bd"

    delete_response = client.post(
        f"/api/projects/{project['id']}/chat/edits",
        json={
            "message": "Remove the selected tree.",
            "selected_object_id": tree["id"],
        },
    )
    assert delete_response.status_code == 200
    assert tree["id"] not in {
        obj["id"] for obj in delete_response.json()["project"]["preview"]["objects"]
    }
    assert len(manager.messages) == 4


def test_ten_demo_messages_apply_schema_validated_model_commands(client, tmp_path, monkeypatch):
    monkeypatch.setattr(quick_chat, "read", lambda *_: None)  # The rules read most of these first. Here the model does.
    project = _sample(client)
    objects = project["preview"]["objects"]
    building = next(obj for obj in objects if obj["kind"] == "building")
    tree = next(obj for obj in objects if obj["kind"] == "tree")
    replies = [
        {"commands": [{
            "type": "add_object", "kind": "building", "label": "Demo modern building",
            "position": [18, 0, 18], "height": "10 feet", "footprint": "20 by 30 ft",
            "style": "modern", "color": "#ffffff",
        }]},
        {"commands": [{
            "type": "update_object", "object_id": building["id"], "color": "#3978bd",
        }]},
        {"commands": [{
            "type": "update_object", "object_id": building["id"],
            "height": f"{float(building['size'][1]) * 2:g} m",
        }]},
        {"commands": [{
            "type": "move_object", "object_id": building["id"], "position": [3, 0, 4],
        }]},
        {"commands": [{"type": "delete_objects", "object_ids": [tree["id"]]}]},
        {"commands": [{"type": "set_lighting", "time_of_day": "dusk", "weather": "clear"}]},
        {"commands": [{"type": "set_terrain", "roughness": 0.25}]},
        {"commands": [{"type": "delete_objects", "kind": "tree"}]},
        {"commands": [{
            "type": "add_object", "kind": "tree", "label": "Chat pine",
            "position": [-8, 0, -8], "size": [4, 8, 4], "species": "pine",
        }]},
        {"commands": [
            {
                "type": "add_object", "kind": "bench", "label": "Plaza bench one",
                "position": [10, 0, 10], "size": [2, 1, 0.7],
            },
            {
                "type": "add_object", "kind": "bench", "label": "Plaza bench two",
                "position": [13, 0, 10], "size": [2, 1, 0.7],
            },
            {
                "type": "add_object", "kind": "bench", "label": "Plaza bench three",
                "position": [16, 0, 10], "size": [2, 1, 0.7],
            },
        ]},
    ]
    manager = _prepare_model(client, tmp_path, [json.dumps(reply) for reply in replies])
    messages = [
        "Add a modern building 10 feet tall with white walls.",
        "Make the selected building blue.",
        "Make the selected building twice as tall.",
        "Move the selected building to 3 metres north.",
        "Remove the selected tree.",
        "Set the scene to dusk.",
        "Make the terrain flatter.",
        "Remove the trees by the river.",
        "Add a pine tree.",
        "Add three benches to the plaza.",
    ]
    selections = [None, building["id"], building["id"], building["id"], tree["id"], None, None, None, None, None]

    for message, selected_id in zip(messages, selections, strict=True):
        body: dict[str, Any] = {"message": message}
        if selected_id:
            body["selected_object_id"] = selected_id
        response = client.post(f"/api/projects/{project['id']}/chat/edits", json=body)
        assert response.status_code == 200, response.text
        result = response.json()
        assert result["engine"]["kind"] == "llm"
        assert result["engine"]["completion_tokens"] == 41
        assert result["changes"]

    river_summary_json = manager.messages[7][1]["content"].split(
        "Compact scene summary (JSON data):\n", 1
    )[1].split("\n\n", 1)[0]
    river_summary = json.loads(river_summary_json)
    assert river_summary["rivers"]
    assert any(obj["kind"] == "tree" for obj in river_summary["objects"])

    saved = client.get(f"/api/projects/{project['id']}").json()
    saved_objects = saved["preview"]["objects"]
    assert any(obj["label"] == "Demo modern building" for obj in saved_objects)
    assert any(obj["label"] == "Chat pine" for obj in saved_objects)
    assert sum(obj["kind"] == "tree" for obj in saved_objects) == 1
    assert sum(
        obj.get("prop_kind") == "bench" and obj["label"].startswith("Plaza bench")
        for obj in saved_objects
    ) == 3
    assert len(manager.messages) == 10
    assert all(schema is not None for schema in manager.schemas)
