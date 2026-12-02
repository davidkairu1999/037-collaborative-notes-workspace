"""Transactional note operations with explicit optimistic concurrency."""

from datetime import UTC, datetime
from uuid import uuid4

from .db import MAX_REVISION, Database
from .models import ExpectedRevision, NoteInput, NoteUpdate, WorkspaceInput


class MissingResource(Exception):
    pass


class MissingNote(Exception):
    def __init__(self, workspace_revision):
        self.workspace_revision = workspace_revision
        super().__init__("Note no longer exists in this workspace")


class Conflict(Exception):
    def __init__(self, latest, workspace_revision):
        self.latest = latest
        self.workspace_revision = workspace_revision
        super().__init__("Note changed in another client; review the latest revision")


def now():
    return datetime.now(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


class Notes:
    def __init__(self, database: Database):
        self.database = database

    @staticmethod
    def _workspace(conn, workspace_id):
        row = conn.execute(
            "SELECT * FROM workspaces WHERE id=?", (workspace_id,)
        ).fetchone()
        if row is None:
            raise MissingResource("Workspace not found")
        return dict(row)

    @staticmethod
    def _note(conn, workspace, note_id):
        row = conn.execute(
            "SELECT * FROM notes WHERE id=? AND workspace_id=?",
            (note_id, workspace["id"]),
        ).fetchone()
        if row is None:
            raise MissingNote(workspace["revision"])
        return dict(row)

    @staticmethod
    def _notes(conn, workspace_id, q=""):
        rows = conn.execute(
            "SELECT * FROM notes WHERE workspace_id=? ORDER BY updated_at DESC,id ASC",
            (workspace_id,),
        )
        query = q.strip().casefold()
        return [
            dict(row)
            for row in rows
            if query in row["title"].casefold() or query in row["content"].casefold()
        ]

    @staticmethod
    def _advance(conn, workspace):
        if workspace["revision"] == MAX_REVISION:
            raise ValueError("Workspace revision limit reached")
        conn.execute(
            "UPDATE workspaces SET revision=revision+1 WHERE id=?", (workspace["id"],)
        )
        return workspace["revision"] + 1

    @staticmethod
    def _check_revision(note, expected, workspace):
        if note["revision"] != expected:
            raise Conflict(note, workspace["revision"])

    def workspaces(self):
        with self.database.connect() as conn:
            return sorted(
                (dict(row) for row in conn.execute("SELECT * FROM workspaces")),
                key=lambda row: (row["name"].casefold(), row["id"]),
            )

    def create_workspace(self, data: WorkspaceInput):
        with self.database.connect(write=True) as conn:
            identifier = uuid4().hex
            conn.execute(
                "INSERT INTO workspaces VALUES (?,?,?,?,?)",
                (identifier, data.name, data.description, 0, now()),
            )
            return self._workspace(conn, identifier)

    def workspace(self, workspace_id):
        with self.database.connect() as conn:
            return self._workspace(conn, workspace_id)

    def notes(self, workspace_id, q=""):
        with self.database.connect() as conn:
            self._workspace(conn, workspace_id)
            return self._notes(conn, workspace_id, q)

    def note(self, workspace_id, note_id):
        with self.database.connect() as conn:
            workspace = self._workspace(conn, workspace_id)
            return self._note(conn, workspace, note_id)

    def create_note(self, workspace_id, data: NoteInput):
        with self.database.connect(write=True) as conn:
            workspace = self._workspace(conn, workspace_id)
            if (
                conn.execute(
                    "SELECT count(*) FROM notes WHERE workspace_id=?", (workspace_id,)
                ).fetchone()[0]
                >= 200
            ):
                raise ValueError("A workspace can contain at most 200 active notes")
            identifier, timestamp = uuid4().hex, now()
            conn.execute(
                "INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)",
                (
                    identifier,
                    workspace_id,
                    data.title,
                    data.content,
                    data.editor_label,
                    1,
                    timestamp,
                    timestamp,
                ),
            )
            revision = self._advance(conn, workspace)
            return {
                "workspace_revision": revision,
                "note": self._note(conn, workspace, identifier),
            }

    def update_note(self, workspace_id, note_id, data: NoteUpdate):
        with self.database.connect(write=True) as conn:
            workspace = self._workspace(conn, workspace_id)
            note = self._note(conn, workspace, note_id)
            self._check_revision(note, data.expected_revision, workspace)
            if (note["title"], note["content"], note["editor_label"]) == (
                data.title,
                data.content,
                data.editor_label,
            ):
                return {"workspace_revision": workspace["revision"], "note": note}
            if note["revision"] == MAX_REVISION:
                raise ValueError("Note revision limit reached")
            conn.execute(
                "UPDATE notes SET title=?,content=?,editor_label=?,revision=revision+1,"
                "updated_at=? WHERE id=? AND workspace_id=?",
                (
                    data.title,
                    data.content,
                    data.editor_label,
                    now(),
                    note_id,
                    workspace_id,
                ),
            )
            revision = self._advance(conn, workspace)
            return {
                "workspace_revision": revision,
                "note": self._note(conn, workspace, note_id),
            }

    def delete_note(self, workspace_id, note_id, data: ExpectedRevision):
        with self.database.connect(write=True) as conn:
            workspace = self._workspace(conn, workspace_id)
            note = self._note(conn, workspace, note_id)
            self._check_revision(note, data.expected_revision, workspace)
            conn.execute(
                "DELETE FROM notes WHERE id=? AND workspace_id=?",
                (note_id, workspace_id),
            )
            revision = self._advance(conn, workspace)
            return {"workspace_revision": revision, "deleted_id": note_id}

    def sync(self, workspace_id, since_revision):
        with self.database.connect() as conn:
            workspace = self._workspace(conn, workspace_id)
            if since_revision > workspace["revision"]:
                raise ValueError("Sync revision cannot be ahead of the workspace")
            changed = since_revision != workspace["revision"]
            return {
                "workspace": workspace,
                "changed": changed,
                "notes": self._notes(conn, workspace_id) if changed else None,
            }

    def seed(self):
        with self.database.connect(write=True) as conn:
            if conn.execute("SELECT 1 FROM metadata WHERE key='seeded'").fetchone():
                return
            if conn.execute("SELECT count(*) FROM workspaces").fetchone()[0]:
                raise ValueError("Seeding requires an empty workspace database")
            conn.executemany(
                "INSERT INTO workspaces VALUES (?,?,?,?,?)",
                [
                    (
                        "w1",
                        "Studio notes",
                        "Fictional shared planning space.",
                        3,
                        "2026-12-01T08:00:00Z",
                    ),
                    (
                        "w2",
                        "Reading room",
                        "Synthetic reading club workspace.",
                        1,
                        "2026-12-01T08:00:00Z",
                    ),
                ],
            )
            fixtures = [
                (
                    "n1",
                    "w1",
                    "Launch checklist",
                    "- Review the mock catalog\n- Test the local demo\n"
                    "- Record feedback",
                    "Demo Indigo",
                    "09",
                ),
                (
                    "n2",
                    "w1",
                    "Design review",
                    "Use clear labels and generous spacing.\n"
                    "Keep all demonstration records fictional.",
                    "Demo Cedar",
                    "10",
                ),
                (
                    "n3",
                    "w1",
                    "Scratchpad",
                    "<script>alert('demo')</script>\n"
                    "This is literal text, never executable HTML.",
                    "Demo Coral",
                    "11",
                ),
                (
                    "n4",
                    "w2",
                    "Reading queue",
                    "Fictional book club: discuss a sample chapter next week.",
                    "Demo Indigo",
                    "12",
                ),
            ]
            for identifier, workspace_id, title, content, editor, hour in fixtures:
                timestamp = f"2026-12-01T{hour}:00:00Z"
                conn.execute(
                    "INSERT INTO notes VALUES (?,?,?,?,?,?,?,?)",
                    (
                        identifier,
                        workspace_id,
                        title,
                        content,
                        editor,
                        1,
                        timestamp,
                        timestamp,
                    ),
                )
            conn.execute("INSERT INTO metadata VALUES ('seeded','1')")
