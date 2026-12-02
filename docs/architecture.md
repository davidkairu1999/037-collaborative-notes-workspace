# Architecture and decisions

## Runtime and data flow

The production React/strict TypeScript frontend and FastAPI API share `http://127.0.0.1:8037`. A typed API client validates responses before updating UI state. The application factory supplies an owned SQLite database to parameterized services. Local development uses Vite on 5037 with an API proxy; there is no cross-repository runtime dependency.

```mermaid
flowchart LR
  A[Browser context A] --> API[FastAPI routes]
  B[Browser context B] --> API
  API --> S[Revision-aware note service]
  S --> DB[(Owned SQLite database)]
  DB --> S
  S --> API
  API --> A
  API --> B
```

## Database model

| Record | Responsibility |
| --- | --- |
| Metadata | Database owner/schema version and one-time seed marker |
| Workspaces | Stable ID, name, description, current workspace revision, UTC creation time |
| Notes | Stable ID, workspace relationship, title, literal content, fictional editor label, note revision and UTC timestamps |

Foreign keys enforce note/workspace relationships. Note lists are ordered by updated time descending and ID ascending. A note mutation and workspace counter change share one `BEGIN IMMEDIATE` transaction. Failed writes roll back; all connection lifecycles close reliably. Owned database handling rejects unrelated existing databases and unsafe paths rather than adopting their contents.

## API contract

All table routes below use `/api`; health is `/api/health`. Generated references are `/openapi.json` and the local `/docs` page.

| Method and route | Behavior |
| --- | --- |
| GET /workspaces | List fictional workspaces |
| POST /workspaces | Create a name/description record |
| GET /workspaces/{workspace} | Read current workspace metadata |
| GET /workspaces/{workspace}/notes?q= | Case-insensitive literal title/content search |
| POST /workspaces/{workspace}/notes | Create a note at revision 1 and increment workspace revision |
| GET /workspaces/{workspace}/notes/{note} | Read a note scoped to its workspace |
| PUT /workspaces/{workspace}/notes/{note} | Compare expected revision, then update atomically |
| DELETE /workspaces/{workspace}/notes/{note} | Compare expected revision from JSON body, then delete atomically |
| GET /workspaces/{workspace}/sync?since_revision= | Consistent workspace metadata plus full current note snapshot only when changed |

Workspace names are 1–80 characters, descriptions up to 240; note titles are 1–160 characters, content up to 20,000, search up to 200. Editor labels are the three fictional Demo Indigo/Cedar/Coral values. Each workspace holds at most 200 notes. Titles trim and reject blanks; content preserves literal text. IDs are opaque. Note expected revisions are strict integers from 1 to 2,147,483,647; synchronization cursors accept digit-only integers from 0 to that same maximum.

## Optimistic writes and consistent reads

Expected revision is checked before payload equality. A stale identical payload still rejects with 409. An identical full payload at the current revision is a no-op: neither note nor workspace revision changes. Actual edits increment both exactly once. Update/delete comparisons and writes occur inside the same write transaction, so synchronized contenders cannot both win the same revision.

Conflict responses include the latest saved note and workspace revision. Missing/deleted or wrong-workspace notes return 404 with no latest note. The sync operation reads workspace revision and current note rows inside one read transaction, so the cursor cannot describe a different snapshot. Deletions appear as absence from the replacement snapshot. An unchanged cursor returns `changed: false` and `notes: null`; a future cursor rejects. A new empty workspace at cursor zero initializes to an empty list.

## Draft and synchronization state

The client keeps saved snapshot, draft and base revision separate. Polling may update the visible note list and conflict information, but never advances a dirty draft's base. Visible polling is bounded to three-second intervals, one in-flight request and a five-second timeout, with focus/reconnect refresh. Failed requests surface an offline/retry state without erasing unsaved content.

Comparison shows local and latest text. Explicit reload discards the draft. Manual merge preparation chooses a new base and preserves edited content without saving; a subsequent Save note still performs revision comparison. Deleted-note recovery creates a new ID only after explicit Keep draft as new note and Save note actions. Navigation away from a dirty editor requires explicit discard.

## Local boundaries and trade-offs

Host/Origin checks and a required mutation header protect the same-origin loopback workflow; there is no unrestricted CORS. Notes use React text rendering and textareas, never HTML interpretation. Fictional editor labels are not authorization. No actual notes, public sharing, remote collaboration or authentication are included.

Full workspace snapshots simplify deletion detection and consistency for the bounded 200-note local dataset. This is optimistic document saving with bounded polling, not character-level collaborative CRDT/OT editing. A draft lives in browser memory; closing/reloading the page can lose unsaved content. Immutable history and restore remain unimplemented. Automated checks do not establish personal mastery or security certification.
