# Margin — Collaborative Notes Workspace

Project 037 of Project 100, Level 4 — Full-Stack Engineering. A React/TypeScript and FastAPI local notes workspace backed by SQLite, with revision checks, bounded synchronization and explicit conflict resolution across multiple browser clients.

**Implemented — local verification and source release PASS.** The published application passed 93 backend tests, 35 frontend tests and nine real full-stack browser tests in matching CI. See the [verified release checkpoint](docs/release.md). Personal documentation review, walkthrough and independent practice remain pending.

## Install and run

Use Python 3.12 and Node 24.22.3 (`.nvmrc`). Keep dependencies in project-local environments.

```sh
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m pip install --no-build-isolation -e backend
cd frontend
npm ci
npm run build
cd ..
backend/.venv/bin/python -m notes --db .data/notes.sqlite --frontend frontend/dist --port 8037 --seed
```

Open `http://127.0.0.1:8037` in two separate browser windows or contexts. The frontend and API share that loopback origin. The seed creates two fictional workspaces and four notes once; reopening the same database preserves later edits and deletions. For frontend development, keep the backend running and use `npm run dev` inside `frontend`; Vite listens on loopback port 5037 and proxies `/api`.

## Notes and synchronization

Create workspaces and notes, search title/content, edit plain text, inspect save status and confirm deletion. Every saved note has a stable identifier and revision. Updates and deletions must provide the expected revision; stale writes reject with 409 rather than overwrite a newer note.

Visible clients poll for workspace changes every three seconds, with one request at a time and a five-second timeout. A workspace revision and its complete note snapshot are read consistently. Unchanged snapshots return no note payload. Polling preserves dirty drafts and their original base revision.

A conflict offers comparison, explicit reload/discard or preparation of a manually merged draft against the latest revision. Preparing a merge does not save it; Save note is a separate action. If a note was deleted, the draft can become a new note through an explicit action and save.

Fictional editor labels are demonstration metadata, not authentication. This app has no public backend, remote collaboration, public sharing, CRDT/OT editing or real personal notes. Note contents render as literal text. Immutable revision history and safe restore are deliberately unimplemented learner exercises.

## Verify

```sh
cd backend
.venv/bin/ruff check --config pyproject.toml . ../scripts
.venv/bin/ruff format --config pyproject.toml --check . ../scripts
.venv/bin/pytest --cov=notes --cov-branch --cov-report=term-missing --cov-report=json
.venv/bin/python -m pip check
.venv/bin/pip-audit --disable-pip --no-deps -r requirements-dev.txt
.venv/bin/python -m build --no-isolation
cd ..
backend/.venv/bin/python scripts/verify_wheel.py
cd frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
PLAYWRIGHT_BROWSERS_PATH=../.qa/browsers npx playwright install chromium
npm run test:e2e
npm audit
```

Playwright owns an isolated backend/database on port 8037 and runs actual two-context workflows. Leave that port free. CI installs Chromium's required system dependencies. Installed-wheel verification uses a fresh environment and actual HTTP.

See [architecture](docs/architecture.md), [verification](docs/verification.md), [demonstration](docs/demo.md), [learning guide](docs/learning-guide.md) and [project report](docs/project-report.md). Generated local API references are `/docs` and `/openapi.json`.
