# Local demonstration

Margin uses a real local FastAPI API and SQLite database for fictional notes. Editor labels demonstrate concurrent clients; they are not authenticated identities.

## Start and inspect

Follow the [README installation](../README.md#install-and-run), then run:

```sh
backend/.venv/bin/python -m notes --db .data/notes.sqlite --frontend frontend/dist --port 8037 --seed
```

Open `http://127.0.0.1:8037` in two separate browser windows or contexts. A fresh seed contains Studio notes with Launch checklist, Design review and Scratchpad, plus Reading room with Reading queue. Studio notes begins at workspace revision 3; its notes begin at revision 1. Scratchpad deliberately includes a literal script tag to demonstrate plain-text rendering.

## Reproducible walkthrough

1. Select a workspace, search titles/content and open a note. Create a separate fictional workspace and note for experiments.
2. Open the same note in both clients. Edit both drafts, then save the first.
3. Observe the second client's synchronization/conflict state without losing its unsaved text. Attempt its stale save and inspect the latest saved revision.
4. Compare versions, prepare a manually merged draft and inspect the server before saving. Save explicitly, then observe the other client's refresh.
5. Begin a deletion from an old revision after another client has changed the note; the stale request must reject.
6. Delete a note while the other client holds a draft. Preserve that text as a new note, then save explicitly to allocate a different identifier.
7. Interrupt a request, retain the draft and reconnect/retry. Reload after a successful save to verify persistence.

Nine real browser tests passed, including the two-context workflows above; see [verification](verification.md) for scope and measured results. The published application and matching CI passed; the [release checkpoint](release.md) records the immutable source revision. Immutable revision history and safe restore remain unimplemented independent practice.

## Screenshots

The functioning production frontend connected to the real backend was captured before mutation workflows. Studio notes is at workspace revision 3 with three revision-1 notes; Design review is selected with its original content. All three views passed visual review. The mobile note list intentionally scrolls within its bounded region.

| Viewport width | Actual full-page capture |
| --- | --- |
| 375 px | [Mobile, 375 × 2061](screenshots/notes-375.png) |
| 768 px | [Tablet, 768 × 1303](screenshots/notes-768.png) |
| 1440 px | [Desktop, 1440 × 1141](screenshots/notes-1440.png) |

![Margin desktop workspace](screenshots/notes-1440.png)

## Limits

The app remains local with bounded polling and optimistic document saves. It has no public sharing, remote collaboration, authentication, CRDT/OT engine or revision-history restore feature. Unsaved drafts live in browser memory; closing/reloading may lose them. Use only fictional notes.
