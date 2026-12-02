# Verification record

Date: **2026-12-02**. **Implemented — local verification and source release PASS.** The published application commit has a matching successful CI run. All workspaces, notes and editor labels are fictional; tests use isolated local databases.

| Check | Actual result |
| --- | --- |
| Backend tests and measured coverage | 93 pytest tests passed; statements 374/393 (95.17%); branches 80/86 (93.02%) |
| Backend lint/format/consistency/audit | Ruff lint/format passed for 14 files; pip check passed; all 52 pinned packages audited with zero known vulnerabilities |
| Source/wheel builds and clean installed-wheel verification | No-isolation builds passed; fresh installed-wheel CLI/HTTP checks passed for note CRUD, no-op revisions, stale edit/delete, deleted-note handling, sync and restart persistence |
| Frontend tests | 35 Vitest tests passed across four files, including seven focused synchronization-hook cases |
| Frontend local coverage | Statements 358/405 (88.39%); branches 307/348 (88.21%); functions 95/118 (80.50%); lines 162/168 (96.42%) |
| Frontend install/lint/typecheck/build/audit | npm ci installed 207 packages and audited 208; ESLint, strict TypeScript, production build and npm audit passed with zero known vulnerabilities |
| Actual two-client browser workflows | Nine Playwright tests passed in 17.8 seconds on the production frontend and real API/SQLite |
| Three-width keyboard/axe/overflow checks | 375/768/1440px passed: zero axe violations, no document overflow or page errors; skip-link/dialog focus/Escape verified |
| Actual screenshots and visual review | All three pristine captures visually reviewed; readable workspace/list/editor, visible focus, no overlap or clipping concerns |

The [README](../README.md#verify) provides reproducible commands. Backend coverage includes the `notes` package and CLI. Its 19 CLI statements and six branches were not executed in the unit suite; app/database/models/service modules reached 100% in the measured scope. Separate installed-wheel checks do not alter those unit coverage counts. Local reports are `backend/coverage.json` and `.qa/backend-audit.json`; CI records the audit in `backend/audit.json`.

The backend suite includes concurrent edit/delete races, rollback on workspace-counter failure for create/update/delete, and a WAL-mode concurrent commit during synchronization that verifies metadata and notes come from one consistent snapshot. Clean installed-wheel verification imports outside the source tree and exercises the real CLI/HTTP server, including process restart.

Independent implementation review examined backend validation/schema/routes and transactional service paths, plus the frontend API, synchronization hook and draft state. Revision checks precede no-op comparison; workspace-scoped reads and mutations remain bounded; write transactions include revision/counter changes. The synchronization cursor advances only from complete accepted snapshots. Delete confirmation captures its opened revision. This is an implementation review, not a security certification.

Frontend V8 coverage is configured in `frontend/vite.config.ts`. Unit/component tests use controlled responses for contract validation, draft/conflict/navigation controls and synchronization timing. Seven hook cases cover snapshot cursor integrity, bounded intervals, single-flight refresh, timeout/recovery, hidden-page pause/resume, obsolete workspace responses and empty/network states. These are separate from actual two-context HTTP/SQLite browser execution.

## Browser execution

Playwright owns a disposable SQLite database and serves the production frontend through the actual FastAPI backend on loopback port 8037. Pristine screenshots precede mutation cases. Independent browser contexts share the real backend. A saved revision from client A appeared in dirty client B without replacing its draft or base revision. B received 409 on stale save, compared both versions, prepared a merge without changing the server, and saved explicitly; A then received the merged content through actual polling.

A deletion dialog retained its opened revision while another client saved and its next poll observed the new revision. Confirming still sent the old expected revision and received 409; the saved note survived. A separate deletion left the other client’s unsaved text intact; saving returned 404, then explicit recovery created a different note ID. Another interleaving created an unseen remote note before a local save and proved that mutation revision metadata could not skip the complete snapshot.

Other cases verified workspace/note CRUD, plain-text script content, server search, dirty navigation confirmation, persistence through reload, exact no-op revisions, concurrent actual requests producing one 200/one 409, workspace-scoped read/delete rejection, failed-save draft preservation and polling reconnection. Deliberate network interception simulates failures; successful operations use actual HTTP and SQLite.

The final run followed the last focus-safety change and used Node 24.22.3 and production assets `index-DGPsHBaG.js` / `index-DDxYnkjK.css`. The [actual screenshots](demo.md#screenshots) show pristine Studio notes before mutation tests. The mobile note list intentionally scrolls within a bounded region. All three captures passed visual review; graceful server shutdown left zero owned browser temporary directories.

## Evidence boundaries

Coverage measures executed code, not correctness. Dependency audits concern known advisories at run time. Automated accessibility checks cover configured cases and do not establish complete conformance. There is no public backend, authenticated editor identity, CRDT/OT collaboration or security certification.

| Release evidence | State |
| --- | --- |
| Public repository and ownership | [davidkairu1999/037-collaborative-notes-workspace](https://github.com/davidkairu1999/037-collaborative-notes-workspace), verified public owner and `main` |
| Verified application commit | [`ee5216b0f47688dd59e1218cb7eebddacc330335`](https://github.com/davidkairu1999/037-collaborative-notes-workspace/commit/ee5216b0f47688dd59e1218cb7eebddacc330335); all 56 remote file blobs matched local source/screenshots, with a clean synchronized tree |
| Matching successful CI | [Full-stack verification — run 46968878071](https://github.com/davidkairu1999/037-collaborative-notes-workspace/actions/runs/46968878071) |
| Portfolio/index integration | At this application-release checkpoint: pending; tracked separately in the consolidated batch report |

The matching CI logs confirm 93 pytest tests in 4.28 seconds, 35 Vitest tests and nine Playwright tests in 21.8 seconds, clean dependency audits, package builds and installed-wheel verification including restart persistence. The 17.8-second browser timing above describes the separate local run. CI checked 15 Python files, including the root safeguard script; the local backend check covered 14 files.

The verified CI coverage artifact (ID `15653632690`) measured frontend statements at 359/405 (88.64%), compared with the separate local measurement of 358/405 (88.39%). Both recorded branches 307/348 (88.21%), functions 95/118 (80.50%) and lines 162/168 (96.42%). These are distinct observed runs; no cause for the statement difference is asserted. See [release evidence](release.md) for the verified application revision and subsequent documentation checkpoint distinction.

Personal review, walkthrough and independent history/restore remain pending.
