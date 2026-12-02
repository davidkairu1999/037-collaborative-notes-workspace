import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, messageFor } from './api';
import type { Workspace } from './api';
export default function WorkspaceForm({ onSaved, onCancel, onBusyChange }: { onSaved: (workspace: Workspace) => void; onCancel: () => void; onBusyChange: (busy: boolean) => void }) {
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true); onBusyChange(true);
    try { onSaved(await api.createWorkspace({ name: name.trim(), description: description.trim() })); }
    catch (caught) { setError(messageFor(caught)); }
    finally { setBusy(false); onBusyChange(false); }
  }
  return <form className="workspace-form" onSubmit={submit}><p className="muted">Create a local shared space for fictional notes. Other demo clients can select the same workspace.</p><label>Workspace name<input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label><label>Workspace description<textarea rows={3} maxLength={240} value={description} onChange={e => setDescription(e.target.value)} /></label>{error && <p role="alert" className="error">{error}</p>}<div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button><button disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create workspace'}</button></div></form>;
}
