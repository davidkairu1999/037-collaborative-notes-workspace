import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, noteSchema, workspaceSchema } from './api';
import MergeForm from './MergeForm';
import VersionComparison from './VersionComparison';
import WorkspaceForm from './WorkspaceForm';
import Dialog from './Dialog';
import fixtures from './test-fixtures.json';
const note = noteSchema.parse(fixtures.note);
afterEach(() => vi.restoreAllMocks());
describe('explicit workspace and conflict forms', () => {
  it('creates a workspace with trimmed fields and reports busy state', async () => {
    const user = userEvent.setup(); const workspace = workspaceSchema.parse(fixtures.studio.workspace); const create = vi.spyOn(api, 'createWorkspace').mockResolvedValue(workspace); const saved = vi.fn(); const busy = vi.fn();
    render(<WorkspaceForm onSaved={saved} onCancel={vi.fn()} onBusyChange={busy} />);
    await user.type(screen.getByLabelText('Workspace name'), ' Fictional Lab '); await user.type(screen.getByLabelText('Workspace description'), ' Shared demo '); await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(workspace)); expect(create).toHaveBeenCalledWith({ name: 'Fictional Lab', description: 'Shared demo' }); expect(busy.mock.calls).toEqual([[true], [false]]);
  });
  it('retains a failed workspace form and allows cancellation', async () => {
    const user = userEvent.setup(); vi.spyOn(api, 'createWorkspace').mockRejectedValue(new Error('Offline')); const cancel = vi.fn();
    render(<WorkspaceForm onSaved={vi.fn()} onCancel={cancel} onBusyChange={vi.fn()} />); await user.type(screen.getByLabelText('Workspace name'), 'Retain draft'); await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); expect(screen.getByLabelText('Workspace name')).toHaveValue('Retain draft'); await user.click(screen.getByRole('button', { name: 'Cancel' })); expect(cancel).toHaveBeenCalled();
  });
  it('renders comparison as literal text, including script-like draft contents', () => {
    render(<VersionComparison title="Draft" content="<script>alert('demo')</script>" baseRevision={1} latest={{ ...note, revision: 2 }} />);
    expect(screen.getByRole('region', { name: 'Your draft' })).toHaveTextContent("<script>alert('demo')</script>"); expect(document.querySelector('script')).toBeNull(); expect(screen.getByRole('region', { name: 'Latest saved note' })).toHaveTextContent('SERVER REVISION 2');
  });
  it('compares a removed note without silently recreating it', () => {
    render(<VersionComparison title="Draft" content="Keep this" baseRevision={1} latest={null} />); expect(screen.getByText(/no longer exists/)).toBeInTheDocument(); expect(screen.getByText('Keep this')).toBeInTheDocument();
  });
  it('binds a prepared merge to the displayed captured revision and does not save automatically', async () => {
    const user = userEvent.setup(); const prepared = vi.fn(); const save = vi.spyOn(api, 'save'); const latest = { ...note, revision: 2, content: 'Server text' };
    render(<MergeForm target={{ latest, title: 'Draft title', content: 'My draft' }} onPrepared={prepared} onCancel={vi.fn()} />);
    await user.clear(screen.getByLabelText('Merge content')); await user.type(screen.getByLabelText('Merge content'), 'Server text + my draft'); await user.click(screen.getByRole('button', { name: 'Use merged draft' }));
    expect(prepared).toHaveBeenCalledWith({ latest, title: 'Draft title', content: 'Server text + my draft' }); expect(save).not.toHaveBeenCalled();
  });
  it('keeps merge cancellation explicit and preserves editor text in the parent', async () => {
    const user = userEvent.setup(); const cancel = vi.fn(); render(<MergeForm target={{ latest: note, title: 'Draft', content: 'Retained' }} onPrepared={vi.fn()} onCancel={cancel} />); await user.click(screen.getByRole('button', { name: 'Cancel merge' })); expect(cancel).toHaveBeenCalled();
  });
  it('focuses the first field and blocks native dismissal during mutations', () => {
    const close = vi.fn(); const { rerender } = render(<Dialog title="Editor" busy onClose={close}><input aria-label="Field" /></Dialog>); expect(screen.getByLabelText('Field')).toHaveFocus(); const cancel = new Event('cancel', { cancelable: true }); fireEvent(screen.getByRole('dialog'), cancel); expect(cancel.defaultPrevented).toBe(true); expect(close).not.toHaveBeenCalled();
    rerender(<Dialog title="Editor" onClose={close}><input aria-label="Field" /></Dialog>); fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true })); expect(close).toHaveBeenCalled();
  });
});
