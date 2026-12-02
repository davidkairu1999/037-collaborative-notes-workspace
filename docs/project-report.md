# Project 037 report — Collaborative Notes Workspace

Date: **2026-12-02**. Level 4 — Full-Stack Engineering. Product label: **Margin**.

## Delivery status

**PARTIAL — local implementation and verification passed; source publication and matching CI pending.** Personal learning remains pending. The project is not Completed.

| Release evidence | State |
| --- | --- |
| Intended repository | `davidkairu1999/037-collaborative-notes-workspace`; publication pending |
| Verified application commit | Pending |
| Matching successful workflow | Pending |
| Portfolio/index integration | Pending; tracked separately in the consolidated batch report |
| Documentation review / walkthrough / independent change | Pending |

## Implementation and architecture

React/strict TypeScript provides workspaces, literal-text notes, search, save/synchronization status and explicit conflict resolution. Runtime response validation protects state. FastAPI/Pydantic and SQLite provide stable note identifiers, server persistence and optimistic revision checks.

One write transaction compares revisions, saves/deletes notes and increments the workspace cursor. Unchanged current payloads are no-ops; stale payloads reject. A consistent read transaction returns workspace metadata and its current snapshot. Bounded polling updates clients while preserving dirty drafts and base revisions. Comparison, reload/discard, manual merge preparation and deleted-note recovery require explicit user actions.

## Verification evidence

| Area | Actual result |
| --- | --- |
| Backend tests and coverage | 93 passed; statements 374/393 (95.17%), branches 80/86 (93.02%); runtime modules measured 100%, CLI exercised separately |
| Backend quality/audit/packaging | Ruff lint/format and pip check passed; all 52 pinned packages audited with zero known vulnerabilities; no-isolation source/wheel builds passed |
| Clean installed-wheel verification | Passed from isolated site-packages through real CLI/HTTP: CRUD, current no-op, stale edit/delete, deleted-note handling, sync and process-restart persistence |
| Frontend tests and coverage | 35 passed across four files; statements 358/405 (88.39%), branches 307/348 (88.21%), functions 95/118 (80.50%), lines 162/168 (96.42%) |
| Frontend quality/build/audit | Reproducible npm install, lint, strict TypeScript and production build passed; npm audit reported zero known vulnerabilities |
| Actual two-context browser workflows | Nine tests passed in 17.8 seconds: real synchronization, conflicts/draft preservation, explicit merge/save, stale deletion, deleted-draft recovery, complete snapshot cursor, CRUD/reload, concurrent revisions and network recovery |
| Responsive/accessibility/screenshots | 375/768/1440px passed keyboard/focus, zero axe violations, no document overflow/page errors; all three actual pristine screenshots visually reviewed |
| Published source and matching CI | Pending |

No unexecuted check is claimed as passing. See [verification](verification.md) for measured scope and [demonstration](demo.md) for reproducible workflows and actual screenshots.

## Decisions and limitations

[README](../README.md) covers setup; [architecture](architecture.md) records API/schema, transactions, synchronization and draft decisions; [learning guide](learning-guide.md) provides source-reading order, debugging exercises and interview prompts.

- Note and workspace revisions serve separate write-concurrency and synchronization roles.
- Dirty draft bases never advance silently through polling.
- Preparing a merged draft does not save it; the final explicit save still checks revision.
- Full snapshots simplify deletion detection for a bounded local dataset of at most 200 notes per workspace.
- Fictional local use only; no authenticated editor labels, public sharing, remote collaboration or CRDT/OT claims.
- Unsaved drafts are held in browser memory; history/restore remain unimplemented.
- Automated checks do not establish personal mastery, security certification or full accessibility conformance.

## Pending learning and résumé evidence

The independent challenge is **immutable note revision history and safe restore that creates a new revision**. It remains unimplemented. Personal documentation review, walkthrough and independent change remain pending.

Draft résumé evidence, supported by local execution: **Built a React/TypeScript and FastAPI notes workspace with SQLite persistence, optimistic revisions, consistent polling snapshots and explicit conflict resolution; verified preserved drafts, manual merge and stale deletion through two real browser contexts, with 93 backend, 35 frontend and nine browser tests.**

Source publication remains pending at this record. Do not infer independently completed learning from the delivered implementation.
