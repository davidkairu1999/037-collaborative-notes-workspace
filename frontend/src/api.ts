import { z } from 'zod';
const count = z.number().int().safe().nonnegative();
const id = z.string().min(1); const timestamp = z.iso.datetime({ offset: true });
export const editorLabels = ['Demo Indigo', 'Demo Cedar', 'Demo Coral'] as const;
export type EditorLabel = typeof editorLabels[number];
export const workspaceSchema = z.object({ id, name: z.string().min(1).max(80), description: z.string().max(240), revision: count, created_at: timestamp });
export const noteSchema = z.object({ id, workspace_id: id, title: z.string().min(1).max(160), content: z.string().max(20000), editor_label: z.enum(editorLabels), revision: count.min(1), created_at: timestamp, updated_at: timestamp });
export const notesSchema = z.array(noteSchema).max(200).refine(notes => new Set(notes.map(note => note.id)).size === notes.length, 'Note identifiers must be unique.');
export const syncSchema = z.object({ workspace: workspaceSchema, changed: z.boolean(), notes: notesSchema.nullable() }).refine(result => result.changed === (result.notes !== null) && (result.notes === null || result.notes.every(note => note.workspace_id === result.workspace.id)), 'Sync snapshots must match their workspace.');
const mutationSchema = z.object({ workspace_revision: count, note: noteSchema });
const conflictSchema = z.object({ detail: z.string(), latest: noteSchema.nullable(), workspace_revision: count });
export type Workspace = z.infer<typeof workspaceSchema>;
export type Note = z.infer<typeof noteSchema>;
export type Sync = z.infer<typeof syncSchema>;
export type NoteInput = { title: string; content: string; editor_label: EditorLabel };
export class NotesError extends Error {
  constructor(message: string, public status: number, public latest?: Note | null, public workspaceRevision?: number) { super(message); this.name = 'NotesError'; }
}
async function request<T>(path: string, schema: z.ZodType<T>, options: RequestInit = {}, expectedNote?: { workspaceId: string; noteId: string }): Promise<T> {
  const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Project100', ...options.headers } });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    if (expectedNote && (response.status === 409 || response.status === 404)) {
      const parsed = conflictSchema.safeParse(data);
      if (!parsed.success || response.status === 409 && parsed.data.latest === null || response.status === 404 && parsed.data.latest !== null || parsed.data.latest && (parsed.data.latest.id !== expectedNote.noteId || parsed.data.latest.workspace_id !== expectedNote.workspaceId)) throw new Error('The server returned unexpected conflict data. Your draft is unchanged.');
      throw new NotesError(parsed.data.detail, response.status, parsed.data.latest, parsed.data.workspace_revision);
    }
    const detail = typeof data === 'object' && data !== null && 'detail' in data ? data.detail : null;
    throw new NotesError(typeof detail === 'string' ? detail : Array.isArray(detail) ? 'Check the note fields and supported limits, then try again.' : `The server could not complete this request (${response.status}). Please retry.`, response.status);
  }
  const data: unknown = await response.json(); const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error('The server returned unexpected data. Please retry.');
  return parsed.data;
}
const encoded = encodeURIComponent;
const notePath = (workspaceId: string, noteId?: string) => `/workspaces/${encoded(workspaceId)}/notes${noteId ? `/${encoded(noteId)}` : ''}`;
export const api = {
  workspaces: (signal?: AbortSignal) => request('/workspaces', z.array(workspaceSchema), { signal }),
  createWorkspace: (input: { name: string; description: string }) => request('/workspaces', workspaceSchema, { method: 'POST', body: JSON.stringify(input) }),
  notes: (workspaceId: string, query: string, signal?: AbortSignal) => request(`${notePath(workspaceId)}?${new URLSearchParams({ q: query })}`, notesSchema.refine(notes => notes.every(note => note.workspace_id === workspaceId)), { signal }),
  note: (workspaceId: string, noteId: string, signal?: AbortSignal) => request(notePath(workspaceId, noteId), noteSchema.refine(note => note.id === noteId && note.workspace_id === workspaceId), { signal }, { workspaceId, noteId }),
  sync: (workspaceId: string, sinceRevision: number, signal?: AbortSignal) => request(`/workspaces/${encoded(workspaceId)}/sync?since_revision=${sinceRevision}`, syncSchema.refine(result => result.workspace.id === workspaceId && result.workspace.revision >= sinceRevision && result.changed === (result.workspace.revision !== sinceRevision)), { signal }),
  save: (workspaceId: string, input: NoteInput, base?: Note) => request(notePath(workspaceId, base?.id), mutationSchema.refine(result => result.note.workspace_id === workspaceId && (!base || result.note.id === base.id && (result.note.revision === base.revision || result.note.revision === base.revision + 1))), { method: base ? 'PUT' : 'POST', body: JSON.stringify(base ? { ...input, expected_revision: base.revision } : input) }, base ? { workspaceId, noteId: base.id } : undefined),
  remove: (workspaceId: string, noteId: string, expectedRevision: number) => request(notePath(workspaceId, noteId), z.object({ workspace_revision: count, deleted_id: id }).refine(result => result.deleted_id === noteId), { method: 'DELETE', body: JSON.stringify({ expected_revision: expectedRevision }) }, { workspaceId, noteId }),
};
export const messageFor = (error: unknown) => error instanceof Error ? error.message : 'Unable to reach the server. Your draft is unchanged.';
