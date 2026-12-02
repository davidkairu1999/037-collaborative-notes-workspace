# Learning guide

Personal documentation review, walkthrough and independent practice remain pending. Passing implementation checks do not establish learner mastery or a Completed milestone.

## Read in order

1. `backend/src/notes/models.py`: title/content/editor constraints and expected revisions.
2. `backend/src/notes/db.py`: owned schema, relationships and transaction lifecycle.
3. `backend/src/notes/service.py`: revision comparison, no-op handling, atomic writes and snapshot reads.
4. `backend/src/notes/app.py`: successful/error contracts and local request boundaries.
5. `frontend/src/api.ts`, synchronization hook and editor state: runtime validation, saved/base/draft separation and explicit merge.
6. Backend race/rollback tests and `frontend/e2e/notes.spec.ts`: compare isolated invariants with actual two-browser-context interaction.

## Predict and debug

- Open revision 1 in two clients. Save A, then save B without reloading. Predict the HTTP result, saved revision and surviving draft.
- Send the same payload with a current revision and then a stale revision. Explain why these requests have different outcomes.
- Delete a note in one client while the other holds unsaved edits. Recover its text as a new note and verify the identifier changes.
- Prepare a manual merge, then inspect the server before Save note. Explain why preparation alone must not persist.
- Interrupt polling, edit locally, restore connectivity and observe whether the base revision changes silently.
- Read a workspace snapshot while another client writes. Trace why its workspace cursor and rows must share one read transaction.
- Search for a literal script tag and SQL wildcard characters. Explain search behavior and why content remains harmless text.
- Inject a failure after updating a note but before incrementing its workspace. Verify rollback preserves both records.

## Interview prompts

- How do note revisions and workspace synchronization revisions differ?
- Why must expected revision be checked inside the write transaction?
- Why must stale revision checks precede no-op comparisons?
- What happens when a client misses an intermediate update or deletion?
- Why is a full snapshot reasonable here, and when would change events be preferable?
- How does preserving a draft differ from silently merging it?
- What does an actual two-context test prove beyond mocked component responses?
- Why are fictional editor labels not authentication?

## Reserved independent challenge — unimplemented

Add **immutable note revision history and a safe restore operation that creates a new revision**. Preserve historical title/content/editor metadata without rewriting it. Define expected-revision requirements for restore, write restored content and history atomically, expose API/frontend controls and test stale restores, deletion boundaries, rollback and concurrent contenders.

History and restore are absent from the delivered implementation. Do not mark this exercise or personal learning flags complete until the learner independently implements and explains it.
