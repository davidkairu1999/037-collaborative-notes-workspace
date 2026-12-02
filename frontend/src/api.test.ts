import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, messageFor, noteSchema, NotesError, syncSchema } from './api';
import { excerpt, noteDate } from './format';
import fixtures from './test-fixtures.json';
const note = noteSchema.parse(fixtures.note);
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());
describe('validated revision API', () => {
  it('loads workspaces and scoped literal server search with cancellation', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.workspaces)).mockResolvedValueOnce(response(fixtures.notes)); vi.stubGlobal('fetch', fetch); const signal = new AbortController().signal;
    expect(await api.workspaces(signal)).toHaveLength(2); expect(await api.notes('w1', 'mock_%', signal)).toHaveLength(3);
    expect(fetch.mock.calls[1][0]).toBe('/api/workspaces/w1/notes?q=mock_%25'); expect(fetch.mock.calls[1][1].signal).toBe(signal);
  });
  it('reads sync from a complete snapshot cursor and handles unchanged empty workspaces', async () => {
    const empty = { workspace: { ...fixtures.studio.workspace, revision: 0 }, changed: false, notes: null };
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.studio)).mockResolvedValueOnce(response(empty)); vi.stubGlobal('fetch', fetch);
    expect((await api.sync('w1', 0)).notes).toHaveLength(3); expect((await api.sync('w1', 0)).notes).toBeNull();
    expect(fetch.mock.calls[0][0]).toBe('/api/workspaces/w1/sync?since_revision=0');
  });
  it('creates workspaces and notes without invented existing revisions', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.studio.workspace)).mockResolvedValueOnce(response({ workspace_revision: 4, note })); vi.stubGlobal('fetch', fetch);
    await api.createWorkspace({ name: 'Practice', description: '' }); await api.save('w1', { title: 'Title', content: '  Plain text\n', editor_label: 'Demo Indigo' });
    expect(fetch.mock.calls[0][1].method).toBe('POST'); expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ title: 'Title', content: '  Plain text\n', editor_label: 'Demo Indigo' });
    expect(fetch.mock.calls[1][1].headers['X-Requested-With']).toBe('Project100');
  });
  it('sends the exact base revision for update and deletion', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ workspace_revision: 4, note: { ...note, revision: 2 } })).mockResolvedValueOnce(response({ workspace_revision: 5, deleted_id: 'n1' })); vi.stubGlobal('fetch', fetch);
    await api.save('w1', { title: note.title, content: 'changed', editor_label: 'Demo Cedar' }, note); await api.remove('w1', 'n1', 1);
    expect(JSON.parse(fetch.mock.calls[0][1].body).expected_revision).toBe(1); expect(fetch.mock.calls[0][1].method).toBe('PUT');
    expect(fetch.mock.calls[1][1].method).toBe('DELETE'); expect(fetch.mock.calls[1][1].headers['Content-Type']).toBe('application/json'); expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ expected_revision: 1 });
  });
  it('preserves typed conflict and missing-note payloads for explicit recovery', async () => {
    const latest = { ...note, revision: 2 }; const fetch = vi.fn().mockResolvedValueOnce(response({ detail: 'Revision changed', latest, workspace_revision: 4 }, 409)).mockResolvedValueOnce(response({ detail: 'Deleted', latest: null, workspace_revision: 5 }, 404)); vi.stubGlobal('fetch', fetch);
    await expect(api.save('w1', { title: note.title, content: 'draft', editor_label: 'Demo Indigo' }, note)).rejects.toMatchObject({ status: 409, latest, workspaceRevision: 4 });
    await expect(api.remove('w1', 'n1', 1)).rejects.toMatchObject({ status: 404, latest: null, workspaceRevision: 5 });
  });
  it('rejects conflict payloads for another note, missing latest, and malformed success identities', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ detail: 'Conflict', latest: { ...note, id: 'n2' }, workspace_revision: 4 }, 409)).mockResolvedValueOnce(response({ detail: 'Conflict', latest: null, workspace_revision: 4 }, 409)).mockResolvedValueOnce(response({ ...note, id: 'wrong' })); vi.stubGlobal('fetch', fetch);
    await expect(api.remove('w1', 'n1', 1)).rejects.toThrow('unexpected conflict'); await expect(api.remove('w1', 'n1', 1)).rejects.toThrow('unexpected conflict'); await expect(api.note('w1', 'n1')).rejects.toThrow('unexpected data');
  });
  it('returns actionable validation and transport failures without discarding context', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ detail: [{}] }, 422)).mockResolvedValueOnce(new Response('offline', { status: 503 })); vi.stubGlobal('fetch', fetch);
    await expect(api.workspaces()).rejects.toThrow('Check the note fields'); await expect(api.workspaces()).rejects.toThrow('(503)'); expect(messageFor(null)).toContain('draft is unchanged'); expect(messageFor(new NotesError('Conflict', 409))).toBe('Conflict');
  });
  it('validates immutable identifiers, unique snapshots, and revision types', () => {
    expect(syncSchema.parse(fixtures.studio).workspace.revision).toBe(3);
    expect(syncSchema.safeParse({ ...fixtures.studio, changed: false }).success).toBe(false);
    expect(syncSchema.safeParse({ ...fixtures.studio, notes: [note, note] }).success).toBe(false);
    expect(syncSchema.safeParse({ ...fixtures.studio, notes: [{ ...note, workspace_id: 'w2' }] }).success).toBe(false);
    for (const revision of [0, 1.5, true, '1']) expect(noteSchema.safeParse({ ...note, revision }).success).toBe(false);
  });
  it('keeps literal content in safe excerpts and formats timestamps in UTC', () => {
    expect(excerpt('<script>literal</script>\n next')).toBe('<script>literal</script> next'); expect(excerpt('  ')).toContain('empty page'); expect(excerpt('x'.repeat(200))).toHaveLength(110);
    expect(noteDate('2026-12-01T09:00:00Z')).toBe('Dec 1, 9:00 AM');
  });
});
