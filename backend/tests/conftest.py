import pytest
from fastapi.testclient import TestClient

from notes import create_app

ORIGIN = "http://127.0.0.1:8037"
HEADERS = {"Origin": ORIGIN, "X-Requested-With": "Project100"}


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "notes.sqlite3"


@pytest.fixture
def app(db_path):
    return create_app(db_path)


@pytest.fixture
def client(app):
    with TestClient(app, base_url=ORIGIN, headers=HEADERS) as connection:
        yield connection


@pytest.fixture
def workspace_data():
    return {"name": "Test workspace", "description": "Fictional fixture"}
