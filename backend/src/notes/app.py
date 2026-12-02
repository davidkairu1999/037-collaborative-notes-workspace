"""HTTP routes and loopback request boundary for the notes application."""

import json
import re
from html import escape
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import FastAPI, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import Database
from .models import (
    DeletedNote,
    ExpectedRevision,
    Health,
    Note,
    NoteInput,
    NoteUpdate,
    SavedNote,
    Sync,
    Workspace,
    WorkspaceInput,
)
from .service import Conflict, MissingNote, MissingResource, Notes

DEFAULT_ORIGINS = ("http://127.0.0.1:8037", "http://127.0.0.1:5037")


def checked_origins(origins: tuple[str, ...]) -> tuple[str, ...]:
    for origin in origins:
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}", origin):
            raise ValueError("Only exact http://127.0.0.1:PORT origins are supported")
        port = urlsplit(origin).port
        if port is None or not 1 <= port <= 65535:
            raise ValueError("Origin port is outside the supported range")
    if not origins:
        raise ValueError("At least one allowed origin is required")
    return origins


def create_app(
    database_path: Path,
    frontend_dir: Path | None = None,
    *,
    allowed_origins: tuple[str, ...] = DEFAULT_ORIGINS,
) -> FastAPI:
    """Create an independently configured app; import never opens a database."""
    origins = checked_origins(allowed_origins)
    hosts = {urlsplit(origin).netloc for origin in origins}
    service = Notes(Database(database_path))
    app = FastAPI(
        title="Project 037 · Collaborative Notes Workspace",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
    )
    app.state.notes = service

    @app.middleware("http")
    async def local_boundary(request: Request, call_next):
        if (
            len(request.headers.getlist("host")) != 1
            or request.headers.get("host") not in hosts
        ):
            return JSONResponse({"detail": "Untrusted request host"}, status_code=400)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            if request.headers.getlist("origin") not in [
                [origin] for origin in origins
            ] or request.headers.getlist("x-requested-with") != ["Project100"]:
                return JSONResponse(
                    {"detail": "Mutation origin or request header rejected"},
                    status_code=403,
                )
            if (
                request.method in {"POST", "PUT", "PATCH", "DELETE"}
                and request.headers.get("content-type", "").split(";")[0]
                != "application/json"
            ):
                return JSONResponse({"detail": "Use application/json"}, status_code=415)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "connect-src 'self'; frame-ancestors 'none'"
        )
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request, exc):
        # Escaped JSON also safely reports malformed surrogate input rejected
        # by the model, without failing during UTF-8 response encoding.
        return Response(
            json.dumps({"detail": jsonable_encoder(exc.errors())}, ensure_ascii=True),
            status_code=422,
            media_type="application/json",
        )

    @app.exception_handler(MissingResource)
    async def missing(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.exception_handler(ValueError)
    async def invalid_value(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @app.get("/api/health", response_model=Health)
    def health():
        with service.database.connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return {
            "status": "ok",
            "application": "project100-notes",
            "schema_version": 1,
        }

    @app.exception_handler(Conflict)
    async def conflict(_request, exc):
        return JSONResponse(
            {
                "detail": str(exc),
                "latest": exc.latest,
                "workspace_revision": exc.workspace_revision,
            },
            status_code=409,
        )

    @app.exception_handler(MissingNote)
    async def missing_note(_request, exc):
        return JSONResponse(
            {
                "detail": str(exc),
                "latest": None,
                "workspace_revision": exc.workspace_revision,
            },
            status_code=404,
        )

    @app.get("/api/workspaces", response_model=list[Workspace])
    def workspaces():
        return service.workspaces()

    @app.post("/api/workspaces", response_model=Workspace, status_code=201)
    def create_workspace(data: WorkspaceInput):
        return service.create_workspace(data)

    @app.get("/api/workspaces/{workspace_id}", response_model=Workspace)
    def workspace(workspace_id: str):
        return service.workspace(workspace_id)

    @app.get("/api/workspaces/{workspace_id}/notes", response_model=list[Note])
    def notes(workspace_id: str, q: Annotated[str, Query(max_length=200)] = ""):
        return service.notes(workspace_id, q)

    @app.get("/api/workspaces/{workspace_id}/notes/{note_id}", response_model=Note)
    def note(workspace_id: str, note_id: str):
        return service.note(workspace_id, note_id)

    @app.post(
        "/api/workspaces/{workspace_id}/notes",
        response_model=SavedNote,
        status_code=201,
    )
    def create_note(workspace_id: str, data: NoteInput):
        return service.create_note(workspace_id, data)

    @app.put("/api/workspaces/{workspace_id}/notes/{note_id}", response_model=SavedNote)
    def update_note(workspace_id: str, note_id: str, data: NoteUpdate):
        return service.update_note(workspace_id, note_id, data)

    @app.delete(
        "/api/workspaces/{workspace_id}/notes/{note_id}", response_model=DeletedNote
    )
    def delete_note(workspace_id: str, note_id: str, data: ExpectedRevision):
        return service.delete_note(workspace_id, note_id, data)

    @app.get("/api/workspaces/{workspace_id}/sync", response_model=Sync)
    def sync(
        workspace_id: str,
        since_revision: Annotated[str, Query(pattern=r"^[0-9]{1,10}$")] = "0",
    ):
        revision = int(since_revision)
        if revision > 2147483647:
            raise ValueError("Sync revision is outside the supported range")
        return service.sync(workspace_id, revision)

    @app.get("/docs", response_class=HTMLResponse, include_in_schema=False)
    def documentation():
        schema = app.openapi()
        operations = "".join(
            "<details><summary>"
            + escape(method.upper() + " " + path)
            + "</summary><pre>"
            + escape(json.dumps(operation, indent=2))
            + "</pre></details>"
            for path, methods in schema["paths"].items()
            for method, operation in methods.items()
        )
        return (
            "<!doctype html><html lang='en'><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            "<title>Notes API reference</title><style>"
            "body{font:1rem system-ui;max-width:70rem;margin:2rem auto;padding:1rem}"
            "summary{cursor:pointer;padding:.8rem;background:#e9f1ef;margin-top:1rem}"
            "pre{white-space:pre-wrap;overflow-wrap:anywhere}"
            ":focus-visible{outline:3px solid #086b57}</style><main>"
            "<h1>Notes API reference</h1><p>Generated from the OpenAPI contract. "
            "<a href='/openapi.json'>Download OpenAPI JSON</a>.</p>"
            "<p>Mutations require an allowed Origin and "
            "X-Requested-With: Project100 header. "
            "Notes are plaintext; editor labels are fictional, not authentication.</p>"
            + operations
            + "<h2>Models</h2><pre>"
            + escape(json.dumps(schema.get("components", {}), indent=2))
            + "</pre></main></html>"
        )

    if frontend_dir is not None:
        directory = frontend_dir.resolve(strict=True)
        if not directory.is_dir() or not (directory / "index.html").is_file():
            raise ValueError("Frontend directory must contain a production index.html")
        app.mount("/", StaticFiles(directory=directory, html=True), name="frontend")
    return app
