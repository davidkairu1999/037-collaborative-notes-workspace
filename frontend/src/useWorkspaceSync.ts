import { useCallback, useEffect, useRef, useState } from 'react';
import { api, messageFor } from './api';
import type { Note, Workspace } from './api';
export type Snapshot = { workspace: Workspace; notes: Note[] };
type SyncState = { workspaceId: string; snapshot: Snapshot | null; status: 'Checking' | 'Synced' | 'Offline' | 'Paused'; error: string };
export const POLL_INTERVAL = 3000;
export const REQUEST_TIMEOUT = 5000;
export default function useWorkspaceSync(workspaceId: string) {
  const [state, setState] = useState<SyncState>({ workspaceId, snapshot: null, status: 'Checking', error: '' });
  const requestNow = useRef<(minimumRevision?: number) => void>(() => undefined);
  useEffect(() => {
    let disposed = false; let inFlight = false; let queued = false; let cursor = 0; let minimumRevision = 0;
    let snapshot: Snapshot | null = null; let timer: ReturnType<typeof setTimeout> | undefined; let controller: AbortController | null = null;
    const visible = () => document.visibilityState !== 'hidden';
    setState({ workspaceId, snapshot: null, status: visible() ? 'Checking' : 'Paused', error: '' });
    function schedule() { clearTimeout(timer); if (!disposed && visible()) timer = setTimeout(() => void poll(), POLL_INTERVAL); }
    async function poll() {
      if (disposed || !workspaceId || !visible()) return;
      if (inFlight) { queued = true; return; }
      inFlight = true; clearTimeout(timer); controller = new AbortController(); const active = controller; let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; active.abort(); }, REQUEST_TIMEOUT);
      setState(previous => ({ ...previous, status: 'Checking', error: '' }));
      try {
        const result = await api.sync(workspaceId, cursor, active.signal);
        if (disposed || active.signal.aborted) return;
        // Mutation responses never advance cursor. Ignore an older in-flight snapshot
        // and request a full change set from the last complete accepted cursor.
        if (result.workspace.revision < minimumRevision) { queued = true; return; }
        cursor = result.workspace.revision;
        snapshot = { workspace: result.workspace, notes: result.notes ?? snapshot?.notes ?? [] };
        setState({ workspaceId, snapshot, status: visible() ? 'Synced' : 'Paused', error: '' });
      } catch (caught) {
        if (!disposed && (!active.signal.aborted || timedOut)) setState({ workspaceId, snapshot, status: visible() ? 'Offline' : 'Paused', error: timedOut ? 'Sync timed out. Your draft is unchanged.' : messageFor(caught) });
      } finally {
        clearTimeout(timeout); inFlight = false; controller = null;
        if (!disposed) { if (queued && visible()) { queued = false; void poll(); } else schedule(); }
      }
    }
    function refresh(requiredRevision = 0) {
      minimumRevision = Math.max(minimumRevision, requiredRevision);
      clearTimeout(timer);
      if (!visible()) { setState(previous => ({ ...previous, status: 'Paused' })); return; }
      if (inFlight) queued = true; else void poll();
    }
    function visibilityChanged() {
      if (visible()) refresh();
      else { clearTimeout(timer); queued = false; controller?.abort(); setState(previous => ({ ...previous, status: 'Paused' })); }
    }
    const resume = () => refresh();
    requestNow.current = refresh;
    if (workspaceId) refresh();
    document.addEventListener('visibilitychange', visibilityChanged); window.addEventListener('focus', resume); window.addEventListener('online', resume);
    return () => { disposed = true; clearTimeout(timer); controller?.abort(); document.removeEventListener('visibilitychange', visibilityChanged); window.removeEventListener('focus', resume); window.removeEventListener('online', resume); requestNow.current = () => undefined; };
  }, [workspaceId]);
  const refresh = useCallback((minimumRevision?: number) => requestNow.current(minimumRevision), []);
  return { ...state, refresh };
}
