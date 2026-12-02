import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

import pytest
from fastapi.testclient import TestClient

from notes import create_app
from notes.db import MAX_REVISION
from notes.models import ExpectedRevision, NoteInput, NoteUpdate

from .conftest import HEADERS, ORIGIN

BASE = "/api/workspaces/w1"
NOTE = {
    "title": "Fictional draft",
    "content": "Plain text\nSecond line",
    "editor_label": "Demo Indigo",
}


def seeded(app):
    app.state.notes.seed()
    return app.state.notes


def update_body(note, **changes):
    return {
        "title": note["title"],
        "content": note["content"],
        "editor_label": note["editor_label"],
        "expected_revision": note["revision"],
        **changes,
    }


def remove(client, url, revision):
    return client.request("DELETE", url, json={"expected_revision": revision})


def test_health_docs_seed_and_order(client, app):
    assert client.get("/api/health").json() == {
        "status": "ok",
        "application": "project100-notes",
        "schema_version": 1,
    }
    assert (
        client.get("/openapi.json").json()["info"]["title"]
        == "Project 037 · Collaborative Notes Workspace"
    )
    assert "OpenAPI JSON" in client.get("/docs").text
    assert client.get("/api/workspaces").json() == []
    seeded(app)
    assert [w["id"] for w in client.get("/api/workspaces").json()] == ["w2", "w1"]
    notes = client.get(BASE + "/notes").json()
    assert [n["id"] for n in notes] == ["n3", "n2", "n1"]
    assert notes[0]["content"].startswith("<script>alert('demo')</script>\n")
    assert client.get(BASE).json()["revision"] == 3
    assert client.get("/api/workspaces/w2").json()["revision"] == 1


def test_empty_workspace_initial_sync_and_workspace_validation(client):
    workspace = client.post(
        "/api/workspaces", json={"name": "  New fictional room  ", "description": ""}
    ).json()
    assert workspace["name"] == "New fictional room" and workspace["revision"] == 0
    path = "/api/workspaces/" + workspace["id"]
    assert client.get(path + "/notes").json() == []
    assert client.get(path + "/sync").json() == {
        "workspace": workspace,
        "changed": False,
        "notes": None,
    }
    assert client.get(path + "/sync?since_revision=1").status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {"name": "", "description": ""},
        {"name": " \n ", "description": ""},
        {"name": "x" * 81, "description": ""},
        {"name": "Room", "description": "x" * 241},
        {"name": True, "description": ""},
        {"name": "Room", "description": None},
        {"name": "Room", "description": "", "revision": 4},
        {"name": "Bad\x00name", "description": ""},
    ],
)
def test_invalid_workspace_inputs_leave_no_record(client, body):
    assert client.post("/api/workspaces", json=body).status_code == 422
    assert client.get("/api/workspaces").json() == []


def test_create_update_delete_and_sync(client, app):
    seeded(app)
    response = client.post(
        BASE + "/notes", json={**NOTE, "title": "  Fictional draft  "}
    )
    assert response.status_code == 201
    saved = response.json()
    note = saved["note"]
    assert saved["workspace_revision"] == 4 and note["revision"] == 1
    assert note["title"] == NOTE["title"] and note["content"] == NOTE["content"]
    assert note["created_at"] == note["updated_at"]
    url = BASE + "/notes/" + note["id"]
    assert client.get(url).json() == note
    changed = client.put(
        url,
        json=update_body(
            note, content="Edited\nLiteral text", editor_label="Demo Cedar"
        ),
    ).json()
    assert changed["workspace_revision"] == 5 and changed["note"]["revision"] == 2
    assert changed["note"]["created_at"] == note["created_at"]
    assert changed["note"]["updated_at"] >= note["updated_at"]
    snapshot = client.get(BASE + "/sync?since_revision=3").json()
    assert snapshot["changed"] and snapshot["workspace"]["revision"] == 5
    assert snapshot["notes"][0] == changed["note"]
    assert client.get(BASE + "/sync?since_revision=5").json()["notes"] is None
    deleted = remove(client, url, 2)
    assert deleted.status_code == 200 and deleted.json() == {
        "deleted_id": note["id"],
        "workspace_revision": 6,
    }
    snapshot = client.get(BASE + "/sync?since_revision=5").json()
    assert snapshot["workspace"]["revision"] == 6 and len(snapshot["notes"]) == 3
    missing = client.get(url)
    assert missing.status_code == 404 and missing.json()["latest"] is None
    assert missing.json()["workspace_revision"] == 6
    assert client.put(url, json=update_body(note)).status_code == 404
    assert remove(client, url, 2).status_code == 404


def test_current_noop_preserves_every_field_but_stale_noop_conflicts(client, app):
    seeded(app)
    note = client.get(BASE + "/notes/n1").json()
    noop = client.put(BASE + "/notes/n1", json=update_body(note)).json()
    assert noop == {"workspace_revision": 3, "note": note}
    changed = client.put(
        BASE + "/notes/n1", json=update_body(note, content="New text")
    ).json()
    response = client.put(
        BASE + "/notes/n1", json=update_body(changed["note"], expected_revision=1)
    )
    assert response.status_code == 409
    assert response.json()["latest"] == changed["note"]
    assert response.json()["workspace_revision"] == 4
    assert client.get(BASE).json()["revision"] == 4


def test_conflicting_update_delete_and_scope_preserve_current(client, app):
    seeded(app)
    original = client.get(BASE + "/notes/n1").json()
    current = client.put(
        BASE + "/notes/n1", json=update_body(original, title="Another client won")
    ).json()["note"]
    for response in [
        client.put(BASE + "/notes/n1", json=update_body(original)),
        remove(client, BASE + "/notes/n1", 1),
    ]:
        assert response.status_code == 409 and response.json()["latest"] == current
    assert client.get(BASE + "/notes/n1").json() == current
    assert client.get(BASE).json()["revision"] == 4
    for response in [
        client.get(BASE + "/notes/n4"),
        client.put(BASE + "/notes/n4", json=update_body(original)),
        remove(client, BASE + "/notes/n4", 1),
    ]:
        assert response.status_code == 404 and response.json()["latest"] is None
        assert response.json()["workspace_revision"] == 4
    assert client.get("/api/workspaces/w2/notes/n4").json()["revision"] == 1
    assert client.get("/api/workspaces/w2").json()["revision"] == 1


@pytest.mark.parametrize(
    "field,value",
    [
        ("title", ""),
        ("title", " \n"),
        ("title", "x" * 161),
        ("title", 7),
        ("content", None),
        ("content", True),
        ("content", "x" * 20001),
        ("editor_label", "David"),
        ("content", "bad\x00text"),
        ("title", "bad\x00title"),
        ("revision", 1),
    ],
)
def test_invalid_note_inputs_are_atomic(client, app, field, value):
    seeded(app)
    assert client.post(BASE + "/notes", json={**NOTE, field: value}).status_code == 422
    assert client.get(BASE).json()["revision"] == 3
    assert len(client.get(BASE + "/notes").json()) == 3


@pytest.mark.parametrize("field", ["title", "content", "name", "description"])
def test_surrogate_text_rejected_cleanly(client, app, field):
    seeded(app)
    is_note = field in {"title", "content"}
    body = {
        **(NOTE if is_note else {"name": "Room", "description": ""}),
        field: "bad\ud800value",
    }
    response = client.post(
        BASE + "/notes" if is_note else "/api/workspaces",
        content=json.dumps(body),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422 and response.json()["detail"]
    assert client.get(BASE).json()["revision"] == 3
    assert len(client.get("/api/workspaces").json()) == 2


def test_valid_unicode_and_literal_text_preserved(client, app):
    seeded(app)
    content = "\n  Café 東京 📝 <script>alert('demo')</script>\t\n"
    result = client.post(
        BASE + "/notes", json={**NOTE, "title": "Résumé 📝", "content": content}
    ).json()
    assert result["note"]["content"] == content
    assert client.get(BASE + "/notes?q=CAFÉ").json() == [result["note"]]
    assert client.get(BASE + "/notes?q=%25").json() == []
    assert len(client.get(BASE + "/notes?q=SCRIPT").json()) == 2
    assert client.get(BASE + "/notes?q=" + "x" * 201).status_code == 422


@pytest.mark.parametrize("revision", [True, 1.0, "1", 0, -1, MAX_REVISION + 1, None])
def test_strict_expected_revision_on_update_and_delete(client, app, revision):
    seeded(app)
    assert (
        client.put(
            BASE + "/notes/n1", json={**NOTE, "expected_revision": revision}
        ).status_code
        == 422
    )
    assert remove(client, BASE + "/notes/n1", revision).status_code == 422
    assert client.get(BASE).json()["revision"] == 3


def test_revision_required_and_delete_json_boundary(client, app):
    seeded(app)
    assert client.put(BASE + "/notes/n1", json=NOTE).status_code == 422
    assert client.request("DELETE", BASE + "/notes/n1", json={}).status_code == 422
    assert (
        client.request(
            "DELETE",
            BASE + "/notes/n1",
            content="1",
            headers={"Content-Type": "text/plain"},
        ).status_code
        == 415
    )
    assert client.request("DELETE", BASE + "/notes/n1").status_code == 415
    assert (
        client.request(
            "DELETE",
            BASE + "/notes/n1",
            json={"expected_revision": 1, "content": "extra"},
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "cursor", ["-1", "1.0", "true", "2147483648", "99999999999", "", "4"]
)
def test_invalid_sync_cursor(client, app, cursor):
    seeded(app)
    assert client.get(BASE + "/sync?since_revision=" + cursor).status_code == 422


def test_search_order_ties_and_isolation(client, app):
    seeded(app)
    assert [n["id"] for n in client.get(BASE + "/notes?q=DEMO").json()] == [
        "n3",
        "n2",
        "n1",
    ]
    assert client.get(BASE + "/notes?q=reading").json() == []
    with app.state.notes.database.connect(write=True) as conn:
        conn.execute(
            "UPDATE notes SET updated_at='2026-12-01T10:00:00Z' WHERE workspace_id='w1'"
        )
    assert [n["id"] for n in client.get(BASE + "/notes").json()] == ["n1", "n2", "n3"]


def test_two_simultaneous_updates_have_one_winner(client, app):
    seeded(app)
    original = client.get(BASE + "/notes/n1").json()
    barrier = Barrier(2)

    def attempt(text):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as other:
            barrier.wait(timeout=5)
            return other.put(
                BASE + "/notes/n1", json=update_body(original, content=text)
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(attempt, ["Client A", "Client B"]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    winner = next(r.json()["note"] for r in responses if r.status_code == 200)
    loser = next(r.json() for r in responses if r.status_code == 409)
    assert loser["latest"] == winner and loser["workspace_revision"] == 4
    assert winner["revision"] == 2 and client.get(BASE).json()["revision"] == 4


def test_two_simultaneous_deletes_remove_once(client, app):
    seeded(app)
    barrier = Barrier(2)

    def attempt(_):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as other:
            barrier.wait(timeout=5)
            return remove(other, BASE + "/notes/n1", 1)

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(attempt, range(2)))
    assert sorted(r.status_code for r in responses) == [200, 404]
    assert client.get(BASE).json()["revision"] == 4
    assert len(client.get(BASE + "/notes").json()) == 2


def test_update_delete_race_never_silently_loses_winning_update(client, app):
    seeded(app)
    original = client.get(BASE + "/notes/n1").json()
    barrier = Barrier(2)

    def attempt(operation):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as other:
            barrier.wait(timeout=5)
            return (
                other.put(
                    BASE + "/notes/n1",
                    json=update_body(original, content="Winner draft"),
                )
                if operation == "update"
                else remove(other, BASE + "/notes/n1", 1)
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        update, deletion = pool.map(attempt, ["update", "delete"])
    assert (update.status_code, deletion.status_code) in {(200, 409), (404, 200)}
    assert client.get(BASE).json()["revision"] == 4
    if update.status_code == 200:
        assert deletion.json()["latest"] == update.json()["note"]
        assert client.get(BASE + "/notes/n1").json()["content"] == "Winner draft"
    else:
        assert update.json()["latest"] is None
        assert client.get(BASE + "/notes/n1").status_code == 404


@pytest.mark.parametrize("operation", ["create", "update", "delete"])
def test_counter_failure_rolls_back_entire_mutation(client, app, operation):
    service = seeded(app)
    before = client.get(BASE + "/sync").json()
    with service.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_counter BEFORE UPDATE OF revision ON workspaces "
            "BEGIN SELECT RAISE(ABORT,'injected failure'); END"
        )
    with pytest.raises(sqlite3.IntegrityError):
        if operation == "create":
            service.create_note("w1", NoteInput(**NOTE))
        elif operation == "update":
            service.update_note("w1", "n1", NoteUpdate(**NOTE, expected_revision=1))
        else:
            service.delete_note("w1", "n1", ExpectedRevision(expected_revision=1))
    assert client.get(BASE + "/sync").json() == before


def test_sync_revision_and_notes_share_one_snapshot(app):
    service = seeded(app)
    before = service.sync("w1", 0)
    # WAL permits a writer to commit while the reader's snapshot is open.
    with service.database._connection() as conn:
        assert conn.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
    read_started, write_committed = Event(), Event()
    original = service._workspace

    def paused_workspace(conn, workspace_id):
        result = original(conn, workspace_id)
        read_started.set()
        assert write_committed.wait(timeout=5)
        return result

    service._workspace = paused_workspace

    def write():
        assert read_started.wait(timeout=5)
        with service.database.connect(write=True) as conn:
            conn.execute(
                "UPDATE notes SET content='Concurrent change',revision=2 WHERE id='n1'"
            )
            conn.execute("UPDATE workspaces SET revision=4 WHERE id='w1'")
        write_committed.set()

    with ThreadPoolExecutor(max_workers=2) as pool:
        writer = pool.submit(write)
        result = pool.submit(service.sync, "w1", 0).result(timeout=8)
        writer.result(timeout=8)
    service._workspace = original
    assert result == before
    latest = service.sync("w1", 3)
    assert latest["workspace"]["revision"] == 4
    assert (
        next(n for n in latest["notes"] if n["id"] == "n1")["content"]
        == "Concurrent change"
    )


def test_note_limit_delete_frees_capacity_and_database_constraint(client, app):
    service = seeded(app)
    with service.database.connect(write=True) as conn:
        conn.executemany(
            "INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)",
            [
                (
                    f"extra{i}",
                    "w1",
                    f"Synthetic {i}",
                    "",
                    "Demo Indigo",
                    1,
                    "2026-12-01T00:00:00Z",
                    "2026-12-01T00:00:00Z",
                )
                for i in range(197)
            ],
        )
    assert len(client.get(BASE + "/sync").json()["notes"]) == 200
    assert client.post(BASE + "/notes", json=NOTE).status_code == 422
    with (
        pytest.raises(sqlite3.IntegrityError),
        service.database.connect(write=True) as conn,
    ):
        conn.execute(
            "INSERT INTO notes VALUES "
            "('overflow','w1','Over limit','','Demo Indigo',1,'now','now')"
        )
    assert remove(client, BASE + "/notes/n1", 1).status_code == 200
    assert client.post(BASE + "/notes", json=NOTE).status_code == 201
    assert len(client.get(BASE + "/notes").json()) == 200


def test_revision_limits_rollback_and_note_bounds(client, app):
    service = seeded(app)
    with service.database.connect(write=True) as conn:
        conn.execute("UPDATE workspaces SET revision=? WHERE id='w1'", (MAX_REVISION,))
    before = client.get(BASE + "/notes").json()
    assert client.post(BASE + "/notes", json=NOTE).status_code == 422
    assert (
        client.put(
            BASE + "/notes/n1", json={**NOTE, "expected_revision": 1}
        ).status_code
        == 422
    )
    assert remove(client, BASE + "/notes/n1", 1).status_code == 422
    assert client.get(BASE + "/notes").json() == before
    with service.database.connect(write=True) as conn:
        conn.execute("UPDATE workspaces SET revision=3 WHERE id='w1'")
        conn.execute("UPDATE notes SET revision=? WHERE id='n1'", (MAX_REVISION,))
    assert (
        client.put(
            BASE + "/notes/n1", json={**NOTE, "expected_revision": MAX_REVISION}
        ).status_code
        == 422
    )
    for sql in [
        "UPDATE notes SET revision=0 WHERE id='n1'",
        "UPDATE notes SET editor_label='Real person' WHERE id='n1'",
        "UPDATE notes SET workspace_id='missing' WHERE id='n1'",
        "UPDATE workspaces SET revision=-1 WHERE id='w1'",
    ]:
        with (
            pytest.raises(sqlite3.IntegrityError),
            service.database.connect(write=True) as conn,
        ):
            conn.execute(sql)


def test_missing_workspaces_and_persistent_seed_idempotence(client, app, db_path):
    seeded(app)
    for path in ["", "/notes", "/notes/n1", "/sync"]:
        assert client.get("/api/workspaces/missing" + path).status_code == 404
    assert client.post("/api/workspaces/missing/notes", json=NOTE).status_code == 404
    result = client.post(BASE + "/notes", json=NOTE).json()
    remove(client, BASE + "/notes/n1", 1)
    app.state.notes.seed()
    with TestClient(create_app(db_path), base_url=ORIGIN, headers=HEADERS) as reopened:
        reopened.app.state.notes.seed()
        assert (
            reopened.get(BASE + "/notes/" + result["note"]["id"]).json()
            == result["note"]
        )
        assert reopened.get(BASE + "/notes/n1").status_code == 404
        assert reopened.get(BASE).json()["revision"] == 5


def test_seed_requires_empty_workspace_database(client, app):
    client.post("/api/workspaces", json={"name": "Existing", "description": ""})
    with pytest.raises(ValueError, match="empty"):
        app.state.notes.seed()
    assert len(client.get("/api/workspaces").json()) == 1


def test_seed_failure_is_atomic(client, app):
    with app.state.notes.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_seed BEFORE INSERT ON notes WHEN NEW.id='n2' "
            "BEGIN SELECT RAISE(ABORT,'injected failure'); END"
        )
    with pytest.raises(sqlite3.IntegrityError):
        app.state.notes.seed()
    assert client.get("/api/workspaces").json() == []
    with app.state.notes.database.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0] == 0
        assert (
            conn.execute("SELECT 1 FROM metadata WHERE key='seeded'").fetchone() is None
        )
