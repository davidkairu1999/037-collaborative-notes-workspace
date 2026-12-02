# Local Notes API

Python 3.12 and FastAPI serve plaintext notes persisted in owned SQLite databases.
Fictional editor labels identify demonstration clients, not authenticated users.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -e . -r requirements-dev.txt
.venv/bin/python -m notes --db .data/notes.sqlite3 --port 8037 --seed --frontend ../frontend/dist
```

Open http://127.0.0.1:8037. Local API reference: `/docs`; OpenAPI: `/openapi.json`.
Mutations require an allowed `Origin`, `X-Requested-With: Project100`, and JSON.
Updates and deletes require the expected note revision; stale writes return 409
with the latest snapshot. Note revisions range from 1 to 2,147,483,647; workspace
sync revisions begin at zero and share that upper bound. Sync returns at most
200 current notes with up to 20,000 content characters per note, only when the
workspace revision changes. No history, restoration, remote collaboration, or
public sharing is implemented. See repository documentation for conflict flows.
