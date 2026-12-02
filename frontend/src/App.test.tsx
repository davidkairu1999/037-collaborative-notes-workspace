import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { api, noteSchema, NotesError, syncSchema, workspaceSchema } from './api';
import type { Note } from './api';
import useWorkspaceSync from './useWorkspaceSync';
import type { Snapshot } from './useWorkspaceSync';
import fixtures from './test-fixtures.json';
vi.mock('./useWorkspaceSync', () => ({ default: vi.fn() }));
const studio = syncSchema.parse(fixtures.studio); const reading = syncSchema.parse(fixtures.reading); const original = noteSchema.parse(fixtures.note);
let snapshot: Snapshot; let syncError: string;
const refresh = vi.fn();
beforeEach(() => {
  snapshot = { workspace: studio.workspace, notes: studio.notes! }; syncError = ''; refresh.mockReset();
  vi.mocked(useWorkspaceSync).mockImplementation(id => ({ workspaceId: id, snapshot: id === 'w1' ? snapshot : id === 'w2' ? { workspace: reading.workspace, notes: reading.notes! } : null, status: syncError ? 'Offline' : 'Synced', error: syncError, refresh }));
  vi.spyOn(api, 'workspaces').mockResolvedValue(fixtures.workspaces.map(item => workspaceSchema.parse(item)));
});
afterEach(() => vi.restoreAllMocks());
async function openLaunch() {
  const user = userEvent.setup(); await user.click(await screen.findByRole('button', { name: 'Open note Launch checklist' })); return user;
}
function changedNote(revision: number, content = `Remote revision ${revision}`): Note { return { ...original, revision, content, editor_label: 'Demo Cedar', updated_at: `2026-12-02T10:0${revision}:00Z` }; }
function publish(note: Note, workspaceRevision: number) { snapshot = { workspace: { ...studio.workspace, revision: workspaceRevision }, notes: snapshot.notes.map(item => item.id === note.id ? note : item) }; }

describe('draft-safe notes workspace', () => {
  it('defaults to Studio notes despite alphabetical workspace order and renders literal content', async () => {
    render(<App />); const field = await screen.findByRole('textbox', { name: 'Note content' });
    expect(screen.getByRole('combobox', { name: 'Workspace selector' })).toHaveValue('w1'); expect(field).toHaveValue("<script>alert('demo')</script>\nThis is literal text, never executable HTML.");
    expect(document.querySelector('script')).toBeNull(); expect(screen.getByLabelText('Synchronization status')).toHaveTextContent('Synced'); expect(screen.getByText('Base revision 1')).toBeInTheDocument();
  });
  it('preserves dirty draft and original base when a newer snapshot arrives', async () => {
    const { rerender } = render(<App />); await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'My unsaved words' } });
    publish(changedNote(2), 4); rerender(<App />);
    expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue('My unsaved words'); expect(screen.getByText('Base revision 1')).toBeInTheDocument(); expect(screen.getByText(/Latest saved revision: 2/)).toBeInTheDocument();
  });
  it('updates a clean editor from a newer server revision', async () => {
    const { rerender } = render(<App />); await openLaunch(); publish(changedNote(2), 4); rerender(<App />);
    await waitFor(() => expect(screen.getByText('Base revision 2')).toBeInTheDocument()); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue('Remote revision 2');
  });
  it('creates a note with verbatim plaintext and waits for a complete covering snapshot', async () => {
    const user = userEvent.setup(); const saved: Note = { ...original, id: 'new-note', title: 'New page', content: '  Keep spaces\n<script>literal</script>', revision: 1 };
    const save = vi.spyOn(api, 'save').mockResolvedValue({ workspace_revision: 4, note: saved }); render(<App />); await screen.findByRole('button', { name: 'New note' });
    await user.click(screen.getByRole('button', { name: 'New note' })); fireEvent.change(screen.getByRole('textbox', { name: 'Note title' }), { target: { value: ' New page ' } }); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: saved.content } }); await user.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('w1', { title: 'New page', content: saved.content, editor_label: 'Demo Indigo' }, undefined));
    expect(refresh).toHaveBeenCalledWith(4); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue(saved.content); expect(screen.getByText('Base revision 1')).toBeInTheDocument(); expect(screen.queryByText(/removed on the server/)).not.toBeInTheDocument();
  });
  it('requires explicit discard on note and workspace navigation', async () => {
    render(<App />); const user = await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Unsaved' } });
    await user.click(screen.getByRole('button', { name: 'Open note Design review' })); expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument(); await user.click(screen.getByRole('button', { name: 'Keep editing' })); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue('Unsaved');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Workspace selector' }), 'w2'); await user.click(screen.getByRole('button', { name: 'Discard and continue' }));
    expect(await screen.findByRole('button', { name: 'Open note Reading queue' })).toBeInTheDocument(); expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Reading queue');
  });
  it('retains a network-failed draft and retries with the same base revision', async () => {
    const save = vi.spyOn(api, 'save').mockRejectedValue(new Error('Offline')); render(<App />); const user = await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Retain this' } }); await user.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue('Retain this'); await user.click(screen.getByRole('button', { name: 'Save note' })); expect(save.mock.calls[1][2]?.revision).toBe(1);
  });
  it('runs server search and offers sync retry without altering the draft', async () => {
    const search = vi.spyOn(api, 'notes').mockResolvedValue([original]); const { rerender } = render(<App />); const user = await openLaunch();
    await user.type(screen.getByRole('searchbox', { name: 'Search notes' }), 'mock'); await waitFor(() => expect(search).toHaveBeenCalledWith('w1', 'mock', expect.any(AbortSignal))); expect(await screen.findByRole('button', { name: 'Open note Launch checklist' })).toBeInTheDocument();
    syncError = 'Offline; your draft is unchanged.'; rerender(<App />); await user.click(screen.getByRole('button', { name: 'Retry sync' })); expect(refresh).toHaveBeenCalled(); expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Launch checklist');
  });
});
describe('explicit conflict and deletion resolution', () => {
  it('compares then explicitly reloads the validated latest server note', async () => {
    const latest = changedNote(2); vi.spyOn(api, 'save').mockRejectedValue(new NotesError('Revision changed', 409, latest, 4)); render(<App />); const user = await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Local draft' } }); await user.click(screen.getByRole('button', { name: 'Save note' })); await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Compare changes' })); const dialog = screen.getByRole('dialog', { name: 'Compare note versions' }); expect(within(dialog).getByRole('region', { name: 'Your draft' })).toHaveTextContent('Local draft'); expect(within(dialog).getByRole('region', { name: 'Latest saved note' })).toHaveTextContent('Remote revision 2'); await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await user.click(screen.getByRole('button', { name: 'Reload latest and discard draft' })); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue(latest.content); expect(screen.getByText('Base revision 2')).toBeInTheDocument();
  });
  it('pins a merge to the version actually displayed even when polling advances during preparation', async () => {
    const latest = changedNote(2); const newer = changedNote(3); const save = vi.spyOn(api, 'save').mockRejectedValueOnce(new NotesError('Revision changed', 409, latest, 4)).mockRejectedValue(new NotesError('Changed again', 409, newer, 5));
    const { rerender } = render(<App />); const user = await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Local draft' } }); await user.click(screen.getByRole('button', { name: 'Save note' })); await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Prepare merged draft' })); fireEvent.change(screen.getByRole('textbox', { name: 'Merge content' }), { target: { value: latest.content } }); publish(newer, 5); rerender(<App />);
    await user.click(screen.getByRole('button', { name: 'Use merged draft' })); expect(screen.getByText('Base revision 2')).toBeInTheDocument(); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue(latest.content);
    await user.click(screen.getByRole('button', { name: 'Save note' })); await waitFor(() => expect(save).toHaveBeenCalledTimes(2)); expect(save.mock.calls[1][2]?.revision).toBe(2); expect(screen.getByText('Base revision 2')).toBeInTheDocument();
  });
  it('uses the delete revision captured when confirmation opened and preserves state on a stale delete', async () => {
    const latest = changedNote(2); const remove = vi.spyOn(api, 'remove').mockRejectedValue(new NotesError('Stale deletion', 409, latest, 4)); const { rerender } = render(<App />); const user = await openLaunch(); await user.click(screen.getByRole('button', { name: 'Delete note' }));
    publish(latest, 4); rerender(<App />); await user.click(within(screen.getByRole('dialog', { name: 'Delete note?' })).getByRole('button', { name: 'Delete note' }));
    expect(remove).toHaveBeenCalledWith('w1', 'n1', 1); expect(await screen.findByRole('alert')).toHaveTextContent('Stale deletion'); expect(screen.getByText('Base revision 1')).toBeInTheDocument(); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue(original.content);
  });
  it('preserves a deleted-note draft and creates a new identifier only after explicit recovery and save', async () => {
    const recreated = { ...original, id: 'new-id', content: 'Keep my draft' }; const save = vi.spyOn(api, 'save').mockRejectedValueOnce(new NotesError('Deleted', 404, null, 4)).mockResolvedValue({ workspace_revision: 5, note: recreated }); render(<App />); const user = await openLaunch();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Keep my draft' } }); await user.click(screen.getByRole('button', { name: 'Save note' })); await screen.findByRole('alert'); expect(save).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Keep draft as new note' })); expect(save).toHaveBeenCalledTimes(1); expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveValue('Keep my draft'); await user.click(screen.getByRole('button', { name: 'Save note' })); await waitFor(() => expect(save).toHaveBeenCalledTimes(2)); expect(save.mock.calls[1][2]).toBeUndefined();
  });
  it('blocks conflict replacement actions while a second save is in flight', async () => {
    const latest = changedNote(2); let finish!: (value: { workspace_revision: number; note: Note }) => void;
    vi.spyOn(api, 'save').mockRejectedValueOnce(new NotesError('Revision changed', 409, latest, 4)).mockImplementation(() => new Promise(resolve => { finish = resolve; })); render(<App />); const user = await openLaunch(); fireEvent.change(screen.getByRole('textbox', { name: 'Note content' }), { target: { value: 'Draft' } }); await user.click(screen.getByRole('button', { name: 'Save note' })); await screen.findByRole('alert'); await user.click(screen.getByRole('button', { name: 'Save note' }));
    expect(screen.getByRole('button', { name: 'Compare changes' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Reload latest and discard draft' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Prepare merged draft' })).toBeDisabled(); finish({ workspace_revision: 4, note: latest }); await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note content' })).toBeEnabled());
  });
});
