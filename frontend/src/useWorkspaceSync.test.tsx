import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import type { Note, Sync } from './api';
import useWorkspaceSync from './useWorkspaceSync';

vi.mock('./api', () => ({
  api: { sync: vi.fn() },
  messageFor: (error: unknown) => error instanceof Error ? error.message : 'Unable to sync.',
}));

const timestamp = '2026-12-01T09:00:00Z';
const note = (id: string, revision = 1, workspaceId = 'w1'): Note => ({
  id, workspace_id: workspaceId, title: id, content: `Content at revision ${revision}`,
  editor_label: 'Demo Indigo', revision, created_at: timestamp, updated_at: timestamp,
});
const response = (workspaceId: string, revision: number, notes: Note[] | null): Sync => ({
  workspace: { id: workspaceId, name: workspaceId, description: '', revision, created_at: timestamp },
  changed: notes !== null, notes,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}
const flush = () => act(async () => { await Promise.resolve(); });
const advance = (milliseconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(api.sync).mockReset();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('workspace snapshot synchronization', () => {
  it('keeps the full cursor when an unseen remote change precedes a local save', async () => {
    const olderRequest = deferred<Sync>();
    const remoteNote = note('remote-created');
    vi.mocked(api.sync)
      .mockResolvedValueOnce(response('w1', 3, [note('n1')]))
      .mockReturnValueOnce(olderRequest.promise)
      .mockResolvedValueOnce(response('w1', 5, [note('n1', 2), remoteNote]));
    const { result } = renderHook(() => useWorkspaceSync('w1'));
    await flush();
    await advance(3000);
    // A remote creation made workspace revision 4; our own save returned 5.
    act(() => result.current.refresh(5));
    await act(async () => { olderRequest.resolve(response('w1', 4, [note('n1'), remoteNote])); });
    expect(vi.mocked(api.sync).mock.calls.map(call => call[1])).toEqual([0, 3, 3]);
    expect(result.current.snapshot?.workspace.revision).toBe(5);
    expect(result.current.snapshot?.notes).toEqual([note('n1', 2), remoteNote]);
    expect(result.current.status).toBe('Synced');
  });

  it('polls at bounded intervals and retains notes for unchanged responses', async () => {
    vi.mocked(api.sync)
      .mockResolvedValueOnce(response('w1', 3, [note('n1')]))
      .mockResolvedValueOnce(response('w1', 3, null));
    const { result } = renderHook(() => useWorkspaceSync('w1'));
    await flush();
    await advance(2999);
    expect(api.sync).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.sync).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.sync).mock.calls[1][1]).toBe(3);
    expect(result.current.snapshot?.notes).toEqual([note('n1')]);
    expect(result.current.status).toBe('Synced');
  });

  it('coalesces repeated refreshes while one request is in flight', async () => {
    const currentRequest = deferred<Sync>();
    vi.mocked(api.sync)
      .mockResolvedValueOnce(response('w1', 3, [note('n1')]))
      .mockReturnValueOnce(currentRequest.promise)
      .mockResolvedValueOnce(response('w1', 4, null));
    const { result } = renderHook(() => useWorkspaceSync('w1'));
    await flush();
    act(() => { result.current.refresh(); result.current.refresh(); result.current.refresh(); });
    expect(api.sync).toHaveBeenCalledTimes(2);
    await act(async () => { currentRequest.resolve(response('w1', 4, [note('n1', 2)])); });
    expect(api.sync).toHaveBeenCalledTimes(3);
    expect(vi.mocked(api.sync).mock.calls[2][1]).toBe(4);
    expect(result.current.snapshot?.notes).toEqual([note('n1', 2)]);
  });

  it('times out a stalled request without losing the snapshot, then recovers', async () => {
    vi.mocked(api.sync)
      .mockResolvedValueOnce(response('w1', 3, [note('n1')]))
      .mockImplementationOnce((_workspace, _revision, signal) => new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }))
      .mockResolvedValueOnce(response('w1', 4, [note('n1', 2)]));
    const { result } = renderHook(() => useWorkspaceSync('w1'));
    await flush();
    await advance(3000);
    await advance(5000);
    expect(result.current.status).toBe('Offline');
    expect(result.current.error).toContain('timed out');
    expect(result.current.snapshot?.notes).toEqual([note('n1')]);
    await advance(2999);
    expect(api.sync).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(result.current.status).toBe('Synced');
    expect(result.current.snapshot?.notes).toEqual([note('n1', 2)]);
  });

  it('pauses hidden clients, aborts their request and resumes on visibility', async () => {
    let visibility: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.mocked(api.sync)
      .mockResolvedValueOnce(response('w1', 3, [note('n1')]))
      .mockImplementationOnce((_workspace, _revision, signal) => new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }))
      .mockResolvedValueOnce(response('w1', 4, [note('n1', 2)]));
    const { result } = renderHook(() => useWorkspaceSync('w1'));
    act(() => window.dispatchEvent(new Event('online')));
    expect(api.sync).not.toHaveBeenCalled();
    expect(result.current.status).toBe('Paused');
    visibility = 'visible';
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    act(() => result.current.refresh());
    const pendingSignal = vi.mocked(api.sync).mock.calls[1][2]!;
    visibility = 'hidden';
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(pendingSignal.aborted).toBe(true);
    expect(result.current.status).toBe('Paused');
    await advance(10000);
    expect(api.sync).toHaveBeenCalledTimes(2);
    visibility = 'visible';
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(result.current.status).toBe('Synced');
    expect(result.current.snapshot?.workspace.revision).toBe(4);
  });

  it('ignores a late response from a previously selected workspace', async () => {
    const previousRequest = deferred<Sync>();
    vi.mocked(api.sync)
      .mockReturnValueOnce(previousRequest.promise)
      .mockResolvedValueOnce(response('w2', 1, [note('n4', 1, 'w2')]));
    const { result, rerender } = renderHook(({ id }) => useWorkspaceSync(id), { initialProps: { id: 'w1' } });
    const previousSignal = vi.mocked(api.sync).mock.calls[0][2]!;
    rerender({ id: 'w2' });
    await flush();
    expect(previousSignal.aborted).toBe(true);
    await act(async () => { previousRequest.resolve(response('w1', 3, [note('n1')])); });
    expect(result.current.workspaceId).toBe('w2');
    expect(result.current.snapshot?.notes).toEqual([note('n4', 1, 'w2')]);
  });

  it('initializes an empty workspace and recovers from an ordinary network failure', async () => {
    vi.mocked(api.sync)
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce(response('empty', 0, null));
    const { result } = renderHook(() => useWorkspaceSync('empty'));
    await flush();
    expect(result.current.status).toBe('Offline');
    expect(result.current.error).toBe('Network unavailable');
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(result.current.snapshot?.notes).toEqual([]);
    expect(result.current.status).toBe('Synced');
    expect(result.current.error).toBe('');
  });
});
