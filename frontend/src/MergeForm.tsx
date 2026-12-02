import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Note } from './api';
export type MergeTarget = { latest: Note; title: string; content: string };
export default function MergeForm({ target, onPrepared, onCancel }: { target: MergeTarget; onPrepared: (target: MergeTarget) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(target.title); const [content, setContent] = useState(target.content);
  function prepare(event: FormEvent) { event.preventDefault(); onPrepared({ latest: target.latest, title: title.trim(), content }); }
  return <form className="merge-form" onSubmit={prepare}><p className="muted">Compare with saved revision {target.latest.revision}, then edit your merged text. Saved changes are not added automatically. Preparing this draft does not save it.</p><section className="merge-latest" aria-label="Latest saved note for merge"><h3>Latest saved note · Revision {target.latest.revision}</h3><strong>{target.latest.title}</strong><pre>{target.latest.content || '(Empty content)'}</pre></section><label>Merge title<input autoFocus required maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label><label>Merge content<textarea rows={9} maxLength={20000} value={content} onChange={e => setContent(e.target.value)} /></label><p className="small muted">The next save will require revision {target.latest.revision}. A newer server change will require another review.</p><div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel merge</button><button disabled={!title.trim()}>Use merged draft</button></div></form>;
}
