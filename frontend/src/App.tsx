import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, editorLabels, messageFor, NotesError } from './api';
import type { EditorLabel, Note, Workspace } from './api';
import { excerpt, noteDate } from './format';
import useWorkspaceSync from './useWorkspaceSync';
import Dialog from './Dialog';
import WorkspaceForm from './WorkspaceForm';
import VersionComparison from './VersionComparison';
import MergeForm from './MergeForm';
import type { MergeTarget } from './MergeForm';

type Draft = { base: Note | null; title: string; content: string };
type Conflict = { latest: Note | null; message: string };
type Navigation = { kind: 'workspace'; id: string } | { kind: 'note'; note: Note } | { kind: 'new' | 'create-workspace' };
type DeleteTarget = { id: string; revision: number; title: string };
export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]); const [workspaceId, setWorkspaceId] = useState('');
  const [workspaceError, setWorkspaceError] = useState(''); const [workspaceLoading, setWorkspaceLoading] = useState(true); const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const sync = useWorkspaceSync(workspaceId); const [requiredRevision, setRequiredRevision] = useState(0); const initialized = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null); const [basePinned, setBasePinned] = useState(false); const [editorLabel, setEditorLabel] = useState<EditorLabel>('Demo Indigo');
  const [saveError, setSaveError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [conflict, setConflict] = useState<Conflict | null>(null);
  const [query, setQuery] = useState(''); const [searchResults, setSearchResults] = useState<Note[] | null>(null); const [searchLoading, setSearchLoading] = useState(false); const [searchError, setSearchError] = useState(''); const [searchVersion, setSearchVersion] = useState(0);
  const [navigation, setNavigation] = useState<Navigation | null>(null); const [createWorkspace, setCreateWorkspace] = useState(false); const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null); const [comparison, setComparison] = useState<{ draft: Draft; latest: Note | null } | null>(null); const [merge, setMerge] = useState<MergeTarget | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const snapshot = sync.workspaceId === workspaceId && sync.snapshot && sync.snapshot.workspace.revision >= requiredRevision ? sync.snapshot : null;
  const dirty = basePinned || Boolean(draft && (draft.base ? draft.title !== draft.base.title || draft.content !== draft.base.content : draft.title || draft.content));
  const latestSnapshotNote = draft?.base && snapshot ? snapshot.notes.find(note => note.id === draft.base?.id) ?? null : undefined;
  const latest = conflict ? conflict.latest : latestSnapshotNote;
  const conflictVisible = Boolean(draft?.base && (conflict || latest !== undefined && (latest === null || latest.revision > draft.base.revision) && (dirty || deleteTarget)));
  useEffect(() => {
    const controller = new AbortController(); setWorkspaceLoading(true); setWorkspaceError('');
    api.workspaces(controller.signal).then(result => { if (!controller.signal.aborted) { setWorkspaces(result); setWorkspaceId(current => current || result.find(workspace => workspace.id === 'w1')?.id || result[0]?.id || ''); } }).catch(caught => { if (!controller.signal.aborted) setWorkspaceError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setWorkspaceLoading(false); });
    return () => controller.abort();
  }, [workspaceVersion]);
  useEffect(() => {
    if (!snapshot || initialized.current) return;
    initialized.current = true;
    if (snapshot.notes[0]) setDraft({ base: snapshot.notes[0], title: snapshot.notes[0].title, content: snapshot.notes[0].content });
  }, [snapshot]);
  useEffect(() => {
    if (!draft?.base || !latestSnapshotNote || dirty || conflict || deleteTarget || merge || latestSnapshotNote.revision <= draft.base.revision) return;
    setDraft({ base: latestSnapshotNote, title: latestSnapshotNote.title, content: latestSnapshotNote.content }); setNotice(`Updated from server to revision ${latestSnapshotNote.revision}.`);
  }, [draft, latestSnapshotNote, dirty, conflict, deleteTarget, merge]);
  useEffect(() => {
    if (!query.trim() || !workspaceId || !snapshot) { setSearchResults(null); setSearchLoading(false); setSearchError(''); return; }
    const controller = new AbortController(); setSearchLoading(true); setSearchError('');
    const timer = setTimeout(() => {
      api.notes(workspaceId, query.trim(), controller.signal).then(result => { if (!controller.signal.aborted) setSearchResults(result); }).catch(caught => { if (!controller.signal.aborted) setSearchError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setSearchLoading(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, workspaceId, snapshot?.workspace.revision, searchVersion]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  function applyNavigation(target: Navigation) {
    const previouslyFocused = document.activeElement;
    setSaveError(''); setConflict(null); setNotice(''); setBasePinned(false);
    if (target.kind === 'workspace') { initialized.current = false; setRequiredRevision(0); setDraft(null); setWorkspaceId(target.id); setQuery(''); }
    else if (target.kind === 'note') { setDraft({ base: target.note, title: target.note.title, content: target.note.content }); requestAnimationFrame(() => { if (document.activeElement === previouslyFocused) titleInput.current?.focus(); }); }
    else if (target.kind === 'new') { setDraft({ base: null, title: '', content: '' }); requestAnimationFrame(() => { if (document.activeElement === previouslyFocused) titleInput.current?.focus(); }); }
    else { if (draft?.base) setDraft({ base: draft.base, title: draft.base.title, content: draft.base.content }); else setDraft(null); setCreateWorkspace(true); }
  }
  function navigate(target: Navigation) {
    if (busy || target.kind === 'workspace' && target.id === workspaceId || target.kind === 'note' && target.note.id === draft?.base?.id) return;
    if (dirty) setNavigation(target); else applyNavigation(target);
  }
  function reconcileError(caught: unknown) {
    setSaveError(messageFor(caught));
    if (caught instanceof NotesError && (caught.status === 409 || caught.status === 404) && caught.latest !== undefined) { setConflict({ latest: caught.latest, message: caught.message }); sync.refresh(caught.workspaceRevision); }
  }
  async function saveNote(event: FormEvent) {
    event.preventDefault(); if (!draft || busy) return;
    const submitted = draft; setBusy(true); setSaveError(''); setNotice('');
    try {
      const result = await api.save(workspaceId, { title: submitted.title.trim(), content: submitted.content, editor_label: editorLabel }, submitted.base ?? undefined);
      setDraft({ base: result.note, title: result.note.title, content: result.note.content }); setBasePinned(false); setConflict(null); setRequiredRevision(result.workspace_revision); sync.refresh(result.workspace_revision);
      setNotice(submitted.base?.revision === result.note.revision ? `No changes; revision ${result.note.revision} remains current.` : `Saved revision ${result.note.revision}.`);
    } catch (caught) { reconcileError(caught); }
    finally { setBusy(false); }
  }
  async function deleteNote() {
    if (!deleteTarget || busy) return;
    const target = deleteTarget; setBusy(true); setSaveError('');
    try {
      const result = await api.remove(workspaceId, target.id, target.revision);
      setDraft(null); setBasePinned(false); setConflict(null); setRequiredRevision(result.workspace_revision); sync.refresh(result.workspace_revision); setNotice('Note deleted.');
    } catch (caught) { reconcileError(caught); }
    finally { setDeleteTarget(null); setBusy(false); }
  }
  function reloadLatest() {
    if (!latest) return;
    setDraft({ base: latest, title: latest.title, content: latest.content }); setBasePinned(false); setConflict(null); setSaveError(''); setNotice(`Loaded saved revision ${latest.revision}; previous draft discarded.`);
  }
  const visibleNotes = query.trim() ? searchResults ?? [] : snapshot?.notes ?? [];
  const selectedWorkspace = snapshot?.workspace ?? workspaces.find(workspace => workspace.id === workspaceId);
  const removed = Boolean(draft?.base && latest === null);
  const showConflict = conflictVisible || removed;
  return <div className="app-shell"><a className="skip-link" href="#editor">Skip to note editor</a><aside className="workspace-rail"><a className="brand" href="#editor"><span className="brand-mark" aria-hidden="true">m</span>margin<span>.</span></a><p className="rail-kicker">ROOM FOR SHARED THOUGHTS</p><div className="workspace-control"><label>Workspace selector<select aria-label="Workspace selector" value={workspaceId} disabled={workspaceLoading || busy} onChange={e => navigate({ kind: 'workspace', id: e.target.value })}>{workspaces.length ? workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>) : <option value="">No workspaces yet</option>}</select></label><button className="rail-button" disabled={busy || workspaceLoading} onClick={() => navigate({ kind: 'create-workspace' })}><span aria-hidden="true">+</span> Create workspace</button></div><div className="rail-nav"><span className="nav-active"><span aria-hidden="true">▤</span> All notes <b>{snapshot?.notes.length ?? '—'}</b></span></div><div className="rail-about"><span className="eyebrow">LOCAL BY DESIGN</span><h2>A shared page.<br />A clear record.</h2><p>Each save carries a revision. Your unsaved words stay yours until you choose how to resolve a conflict.</p></div><div className="demo-client"><span className="client-avatar">D</span><div><strong>Fictional demo clients</strong><p>Labels are not authentication.</p></div></div></aside>
    <div className="workspace-main"><header className="workspace-header"><div><p className="eyebrow">WORKSPACE</p><h1>{selectedWorkspace?.name ?? 'Your shared workspace'}</h1><p>{selectedWorkspace?.description ?? 'Create a local space for fictional notes.'}</p></div><div className="header-actions"><div className={`sync-indicator ${sync.status.toLowerCase()}`} role="status" aria-label="Synchronization status" aria-live="polite"><span />{workspaceId ? sync.status : 'Choose a workspace'}{snapshot && <small>Workspace revision {snapshot.workspace.revision}</small>}</div><button className="secondary sync-button" disabled={!workspaceId} onClick={() => sync.refresh()}>Sync now</button></div></header>
      {workspaceError && <div className="error workspace-error" role="alert"><p>{workspaceError}</p><button className="secondary" onClick={() => setWorkspaceVersion(value => value + 1)}>Retry workspaces</button></div>}
      {sync.error && <div className="error sync-error" role="alert"><p>{sync.error}</p><button className="secondary" onClick={() => sync.refresh()}>Retry sync</button></div>}
      <div className="notes-layout"><section className="notes-list-panel" aria-labelledby="notes-title"><div className="notes-list-heading"><h2 id="notes-title">Notes <span>{snapshot?.notes.length ?? 0}</span></h2><button disabled={!snapshot || busy || snapshot.notes.length >= 200} onClick={() => navigate({ kind: 'new' })}><span aria-hidden="true">+</span> New note</button></div><label className="search-label">Search notes<input type="search" maxLength={200} placeholder="Search title or content…" value={query} onChange={e => setQuery(e.target.value)} /></label><p className="list-caption">{query.trim() ? 'Server search · title and content' : 'RECENTLY UPDATED'}</p>
      {searchError && <div className="error" role="alert"><p>{searchError}</p><button className="secondary" onClick={() => setSearchVersion(value => value + 1)}>Retry search</button></div>}
      {!snapshot || searchLoading ? <p className="list-empty" role="status">{searchLoading ? 'Searching saved notes…' : 'Loading workspace notes…'}</p> : !visibleNotes.length ? <div className="list-empty"><strong>{query.trim() ? 'No matching notes' : 'A fresh workspace'}</strong><p>{query.trim() ? 'Try another title or phrase.' : 'Create a note to begin a fictional shared record.'}</p></div> : <div className="note-list" role="region" aria-label="Saved notes" tabIndex={0}>{visibleNotes.map(note => <article key={note.id} className={`note-card ${draft?.base?.id === note.id ? 'selected' : ''}`}><button className="note-open" aria-label={`Open note ${note.title}`} aria-pressed={draft?.base?.id === note.id} disabled={busy} onClick={() => navigate({ kind: 'note', note })}>{note.title}</button><p className="note-excerpt">{excerpt(note.content)}</p><div className="note-card-meta"><span>{noteDate(note.updated_at)}</span><span>rev {note.revision}</span></div></article>)}</div>}
      <div className="list-footer"><span className="status-dot" />Up to 200 notes per workspace</div></section>
      <main id="editor" className="editor-panel"><div className="editor-toolbar"><span className="editor-breadcrumb">All notes <span>/</span> {draft?.base ? 'Saved note' : draft ? 'New draft' : 'Select a note'}</span><label>Demo editor<select aria-label="Demo editor" value={editorLabel} disabled={busy} onChange={e => setEditorLabel(e.target.value as EditorLabel)}>{editorLabels.map(label => <option key={label}>{label}</option>)}</select></label></div><div className="editor-status" role="status" aria-live="polite">{busy ? 'Saving changes…' : notice || (dirty ? 'Unsaved draft · your base revision is unchanged.' : 'Changes are saved explicitly. Other demo clients sync while visible.')}</div>
      {draft ? <><div className="note-heading"><div><p className="eyebrow">{draft.base ? `SAVED BY ${draft.base.editor_label.toUpperCase()}` : 'A NEW PAGE'}</p><p className="revision-label">{draft.base ? `Base revision ${draft.base.revision}` : 'New note · no server revision yet'}</p></div><span className={`draft-badge ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved draft' : draft.base ? 'Saved note' : 'New draft'}</span></div>
      {showConflict && <section className="conflict-panel" aria-labelledby="conflict-title"><p className="eyebrow">REVIEW BEFORE SAVING</p><h2 id="conflict-title">{removed ? 'This note was removed on the server.' : 'A newer saved revision is available.'}</h2><p>Your draft is preserved at base revision {draft.base?.revision}.{latest && ` Latest saved revision: ${latest.revision}.`}</p><div className="conflict-actions"><button className="secondary" disabled={busy} onClick={() => setComparison({ draft, latest: latest ?? null })}>Compare changes</button>{latest ? <><button className="secondary" disabled={busy} onClick={reloadLatest}>Reload latest and discard draft</button><button disabled={busy} onClick={() => setMerge({ latest, title: draft.title, content: draft.content })}>Prepare merged draft</button></> : <button disabled={busy} onClick={() => { setDraft({ base: null, title: draft.title, content: draft.content }); setBasePinned(false); setConflict(null); setSaveError(''); setNotice('Draft kept as a new note. Save note to create a new identifier.'); }}>Keep draft as new note</button>}</div></section>}
      <form className="note-form" onSubmit={saveNote}><label>Note title<input ref={titleInput} required maxLength={160} placeholder="Give this thought a title…" value={draft.title} disabled={busy} onChange={e => { setDraft({ ...draft, title: e.target.value }); setSaveError(''); setNotice(''); }} /></label><label>Note content<textarea rows={15} maxLength={20000} placeholder="Write a fictional note. Plain text stays plain text." value={draft.content} disabled={busy} onChange={e => { setDraft({ ...draft, content: e.target.value }); setSaveError(''); setNotice(''); }} /></label><div className="content-footer"><span>Plain text · {draft.content.length.toLocaleString('en-US')} / 20,000 characters</span><span>Editor label: {editorLabel}</span></div>{saveError && <p role="alert" className="error">{saveError} Your draft is unchanged.</p>}<div className="editor-actions"><button type="button" className="danger-button" disabled={!draft.base || busy} onClick={() => { if (draft.base) setDeleteTarget({ id: draft.base.id, revision: draft.base.revision, title: draft.base.title }); }}>Delete note</button><button disabled={busy || !draft.title.trim() || !snapshot || !draft.base && snapshot.notes.length >= 200}>{busy ? 'Saving…' : 'Save note'}</button></div></form>
      <div className="editor-footnote"><span aria-hidden="true">↔</span><p>Server-backed notes, checked every 3 seconds while this page is visible. Conflict resolution is manual; no revision history is stored.</p></div></> : <div className="editor-empty"><span aria-hidden="true">▤</span><h2>A little space to think.</h2><p>Select a saved note or start a new fictional draft. Your workspace keeps stable identifiers and explicit revisions.</p></div>}
      </main></div><footer>Project 037 · Collaborative Notes Workspace <span>Local fictional notes · Demo labels are not accounts</span></footer>
    </div>
    {createWorkspace && <Dialog title="Create workspace" busy={workspaceBusy} onClose={() => setCreateWorkspace(false)}><WorkspaceForm onBusyChange={setWorkspaceBusy} onCancel={() => setCreateWorkspace(false)} onSaved={workspace => { setCreateWorkspace(false); setWorkspaces(current => [...current, workspace]); applyNavigation({ kind: 'workspace', id: workspace.id }); setWorkspaceVersion(value => value + 1); }} /></Dialog>}
    {navigation && <Dialog title="Discard unsaved changes?" onClose={() => setNavigation(null)}><div className="dialog-copy"><p>Your current draft has unsaved changes. Keep editing, or discard it before continuing.</p><div className="form-actions"><button className="secondary" onClick={() => setNavigation(null)}>Keep editing</button><button onClick={() => { const target = navigation; setNavigation(null); applyNavigation(target); }}>Discard and continue</button></div></div></Dialog>}
    {deleteTarget && <Dialog title="Delete note?" busy={busy} onClose={() => setDeleteTarget(null)}><div className="dialog-copy"><p>Delete “{deleteTarget.title}” at revision {deleteTarget.revision}? This removes the saved note. {dirty && 'Your unsaved draft will also be discarded if deletion succeeds.'}</p><div className="form-actions"><button className="secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="danger-solid" disabled={busy} onClick={() => void deleteNote()}>{busy ? 'Deleting…' : 'Delete note'}</button></div></div></Dialog>}
    {comparison && <Dialog title="Compare note versions" onClose={() => setComparison(null)}><VersionComparison title={comparison.draft.title} content={comparison.draft.content} baseRevision={comparison.draft.base?.revision ?? 0} latest={comparison.latest} /></Dialog>}
    {merge && <Dialog title="Prepare merged draft" onClose={() => setMerge(null)}><MergeForm target={merge} onCancel={() => setMerge(null)} onPrepared={prepared => { setDraft({ base: prepared.latest, title: prepared.title, content: prepared.content }); setBasePinned(true); setMerge(null); setConflict(null); setSaveError(''); setNotice(`Merged draft prepared against revision ${prepared.latest.revision}. Review and save.`); }} /></Dialog>}
  </div>;
}
