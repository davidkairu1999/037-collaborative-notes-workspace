import { expect, test as base } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

type Workspace = { id: string; name: string; revision: number };
type Note = { id: string; workspace_id: string; title: string; content: string; editor_label: string; revision: number; updated_at: string };
type Saved = { workspace_revision: number; note: Note };
type Snapshot = { workspace: Workspace; changed: boolean; notes: Note[] | null };
const origin = 'http://127.0.0.1:8037';
const headers = { Origin: origin, 'X-Requested-With': 'Project100' };
const test = base.extend<{ peer: Page }>({
  peer: async ({ browser }, use) => {
    const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
    try { await use(await context.newPage()); } finally { await context.close(); }
  },
});

async function get<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok()).toBe(true);
  return await response.json() as T;
}
function notePath(workspaceId: string, noteId?: string) {
  return `/api/workspaces/${workspaceId}/notes${noteId ? `/${noteId}` : ''}`;
}
async function fixture(request: APIRequestContext, name: string) {
  const workspaceResponse = await request.post('/api/workspaces', { headers, data: { name, description: 'Fictional isolated browser workflow.' } });
  expect(workspaceResponse.status()).toBe(201);
  const workspace = await workspaceResponse.json() as Workspace;
  const noteResponse = await request.post(notePath(workspace.id), { headers, data: { title: 'Shared draft', content: 'Original fictional text.', editor_label: 'Demo Indigo' } });
  expect(noteResponse.status()).toBe(201);
  return { workspace, ...(await noteResponse.json() as Saved) };
}
async function open(page: Page, workspaceId = 'w1') {
  await page.goto('/');
  await expect(page.getByLabel('Workspace selector', { exact: true })).toBeEnabled();
  if (workspaceId !== 'w1') await page.getByLabel('Workspace selector', { exact: true }).selectOption(workspaceId);
  await expect(page.getByLabel('Synchronization status', { exact: true })).toContainText('Synced');
}
async function openNote(page: Page, title: string) {
  await page.getByRole('button', { name: `Open note ${title}`, exact: true }).click();
  await expect(page.getByLabel('Note title', { exact: true })).toHaveValue(title);
}
async function save(page: Page, method = 'PUT') {
  const response = page.waitForResponse(value => value.request().method() === method && /\/notes(?:\/[^/?]+)?$/.test(new URL(value.url()).pathname));
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  const result = await response;
  expect(result.ok()).toBe(true);
  return await result.json() as Saved;
}
async function triggerRefresh(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

// All screenshot cases precede mutations, showing the exact fictional seed.
for (const width of [375, 768, 1440]) {
  test(`pristine ${width}px keyboard, accessibility, overflow and screenshot`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page);
    expect((await get<Workspace[]>(request, '/api/workspaces')).map(item => [item.id, item.revision])).toEqual([['w2', 1], ['w1', 3]]);
    expect((await get<Note[]>(request, notePath('w1'))).map(note => [note.id, note.revision])).toEqual([['n3', 1], ['n2', 1], ['n1', 1]]);
    await expect(page.getByRole('button', { name: /^Open note / })).toHaveCount(3);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to note editor', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
    await expect(page.getByRole('dialog').getByLabel('Workspace name', { exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await openNote(page, 'Design review');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(errors).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 0));
    await mkdir(resolve('../docs/screenshots'), { recursive: true });
    await page.screenshot({ path: resolve(`../docs/screenshots/notes-${width}.png`), fullPage: true, animations: 'disabled' });
  });
}

test('workspace/note CRUD, literal content search, dirty navigation and reload persist through real API', async ({ page, request }) => {
  await open(page);
  await openNote(page, 'Scratchpad');
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue("<script>alert('demo')</script>\nThis is literal text, never executable HTML.");
  await page.getByLabel('Search notes', { exact: true }).fill('SCRIPT');
  await expect(page.getByRole('button', { name: /^Open note / })).toHaveCount(1);
  expect((await get<Note[]>(request, `${notePath('w1')}?q=SCRIPT`)).map(note => note.id)).toEqual(['n3']);
  await page.getByLabel('Search notes', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create workspace', exact: true });
  await dialog.getByLabel('Workspace name', { exact: true }).fill('Browser writing room');
  await dialog.getByRole('textbox', { name: 'Workspace description', exact: true }).fill('Fictional browser-created notes.');
  await dialog.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const workspace = (await get<Workspace[]>(request, '/api/workspaces')).find(item => item.name === 'Browser writing room')!;
  expect(workspace.revision).toBe(0);
  await expect(page.getByLabel('Workspace selector', { exact: true })).toHaveValue(workspace.id);
  await expect(page.getByRole('button', { name: /^Open note / })).toHaveCount(0);
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByLabel('Note title', { exact: true }).fill('Fictional browser note');
  const literal = "<script>alert('fictional')</script>\n100%_ literal notes";
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill(literal);
  const created = await save(page, 'POST');
  expect(created.note).toMatchObject({ workspace_id: workspace.id, revision: 1, content: literal });
  await page.reload();
  await page.getByLabel('Workspace selector', { exact: true }).selectOption(workspace.id);
  await openNote(page, 'Fictional browser note');
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue(literal);
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill(`${literal}\nUnsaved line`);
  await page.getByLabel('Workspace selector', { exact: true }).selectOption('w2');
  const discard = page.getByRole('dialog', { name: 'Discard unsaved changes?', exact: true });
  await discard.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(page.getByLabel('Workspace selector', { exact: true })).toHaveValue(workspace.id);
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue(`${literal}\nUnsaved line`);
  const edited = await save(page);
  expect(edited.note.revision).toBe(2);
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill('Discard this local-only draft.');
  await page.getByLabel('Workspace selector', { exact: true }).selectOption('w2');
  await discard.getByRole('button', { name: 'Discard and continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open note Reading queue', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open note Fictional browser note', exact: true })).toHaveCount(0);
  await page.getByLabel('Workspace selector', { exact: true }).selectOption(workspace.id);
  await openNote(page, 'Fictional browser note');
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue(edited.note.content);
  await page.getByRole('button', { name: 'Delete note', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete note?', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await get<Note>(request, notePath(workspace.id, created.note.id))).toMatchObject({ revision: 2 });
  await page.getByRole('button', { name: 'Delete note', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete note?', exact: true }).getByRole('button', { name: 'Delete note', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Open note / })).toHaveCount(0);
  expect(await get<Note[]>(request, notePath(workspace.id))).toEqual([]);
});

test('two actual contexts preserve a conflicting draft, compare and explicitly merge before saving', async ({ page, peer, request }) => {
  const { workspace, note } = await fixture(request, 'Two-client manual merge');
  await Promise.all([open(page, workspace.id), open(peer, workspace.id)]);
  await Promise.all([openNote(page, note.title), openNote(peer, note.title)]);
  await peer.getByRole('textbox', { name: 'Note content', exact: true }).fill('Second client unsaved draft.');
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill('First client saved contribution.');
  expect((await save(page)).note.revision).toBe(2);
  await expect(peer.getByText(/Latest saved revision: 2\./)).toBeVisible({ timeout: 10000 });
  await expect(peer.getByText('Base revision 1', { exact: true })).toBeVisible();
  await expect(peer.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Second client unsaved draft.');
  const stale = peer.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(notePath(workspace.id, note.id)));
  await peer.getByRole('button', { name: 'Save note', exact: true }).click();
  expect((await stale).status()).toBe(409);
  await peer.getByRole('button', { name: 'Compare changes', exact: true }).click();
  const compare = peer.getByRole('dialog', { name: 'Compare note versions', exact: true });
  await expect(compare).toContainText('Second client unsaved draft.');
  await expect(compare).toContainText('First client saved contribution.');
  await compare.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await peer.getByRole('button', { name: 'Prepare merged draft', exact: true }).click();
  const merge = peer.getByRole('dialog', { name: 'Prepare merged draft', exact: true });
  const combined = 'First client saved contribution.\nSecond client unsaved draft.';
  await merge.getByRole('textbox', { name: 'Merge content', exact: true }).fill(combined);
  await merge.getByRole('button', { name: 'Use merged draft', exact: true }).click();
  await expect(peer.getByText('Base revision 2', { exact: true })).toBeVisible();
  expect(await get<Note>(request, notePath(workspace.id, note.id))).toMatchObject({ revision: 2, content: 'First client saved contribution.' });
  expect((await save(peer)).note).toMatchObject({ revision: 3, content: combined });
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue(combined, { timeout: 10000 });
  await page.reload();
  await page.getByLabel('Workspace selector', { exact: true }).selectOption(workspace.id);
  await openNote(page, note.title);
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue(combined);
});

test('delete confirmation retains its opened revision and deleted-note recovery saves a new ID', async ({ page, peer, request }) => {
  const { workspace, note } = await fixture(request, 'Stale delete and recovery');
  await Promise.all([open(page, workspace.id), open(peer, workspace.id)]);
  await Promise.all([openNote(page, note.title), openNote(peer, note.title)]);
  await peer.getByRole('button', { name: 'Delete note', exact: true }).click();
  const confirmation = peer.getByRole('dialog', { name: 'Delete note?', exact: true });
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill('Newer saved content must survive.');
  await save(page);
  const observed = peer.waitForResponse(response => response.url().includes(`/workspaces/${workspace.id}/sync`) && response.status() === 200);
  await triggerRefresh(peer);
  expect((await (await observed).json() as Snapshot).workspace.revision).toBe(2);
  const deletion = peer.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(notePath(workspace.id, note.id)));
  await confirmation.getByRole('button', { name: 'Delete note', exact: true }).click();
  const rejected = await deletion;
  expect(rejected.request().postDataJSON()).toEqual({ expected_revision: 1 });
  expect(rejected.status()).toBe(409);
  expect(await get<Note>(request, notePath(workspace.id, note.id))).toMatchObject({ revision: 2, content: 'Newer saved content must survive.' });
  await peer.getByRole('button', { name: 'Reload latest and discard draft', exact: true }).click();
  await expect(peer.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Newer saved content must survive.');
  await peer.getByRole('textbox', { name: 'Note content', exact: true }).fill('Recover this unsaved fictional text.');
  await page.getByRole('button', { name: 'Delete note', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete note?', exact: true }).getByRole('button', { name: 'Delete note', exact: true }).click();
  const missing = peer.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(notePath(workspace.id, note.id)));
  await peer.getByRole('button', { name: 'Save note', exact: true }).click();
  expect((await missing).status()).toBe(404);
  await expect(peer.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Recover this unsaved fictional text.');
  await peer.getByRole('button', { name: 'Keep draft as new note', exact: true }).click();
  expect(await get<Note[]>(request, notePath(workspace.id))).toEqual([]);
  const recovered = await save(peer, 'POST');
  expect(recovered.note.id).not.toBe(note.id);
  expect(recovered.note).toMatchObject({ revision: 1, content: 'Recover this unsaved fictional text.' });
  await expect(page.getByRole('button', { name: `Open note ${note.title}`, exact: true })).toBeVisible({ timeout: 10000 });
});

test('a local save cannot skip a remote note that preceded its mutation revision', async ({ page, peer, request }) => {
  const { workspace, note } = await fixture(request, 'Complete snapshot cursor');
  await Promise.all([open(page, workspace.id), open(peer, workspace.id)]);
  await openNote(peer, note.title);
  const pattern = `**/api/workspaces/${workspace.id}/sync?*`;
  await peer.route(pattern, route => route.abort('failed'));
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByLabel('Note title', { exact: true }).fill('Remote note not yet observed');
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill('Created before another client saves its selected note.');
  expect((await save(page, 'POST')).workspace_revision).toBe(2);
  await peer.getByRole('textbox', { name: 'Note content', exact: true }).fill('Local save at workspace revision three.');
  expect((await save(peer)).workspace_revision).toBe(3);
  await peer.unroute(pattern);
  await triggerRefresh(peer);
  await expect(peer.getByRole('button', { name: 'Open note Remote note not yet observed', exact: true })).toBeVisible({ timeout: 10000 });
  const snapshot = await get<Snapshot>(request, `/api/workspaces/${workspace.id}/sync?since_revision=1`);
  expect(snapshot.workspace.revision).toBe(3);
  expect(snapshot.notes).toHaveLength(2);
  await expect(peer.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Local save at workspace revision three.');
});

test('real competing updates, exact no-op and workspace-scoped reads preserve revisions', async ({ request }) => {
  const { workspace, note } = await fixture(request, 'Atomic competing revision');
  const body = { title: note.title, content: note.content, editor_label: note.editor_label, expected_revision: 1 };
  const noOp = await request.put(notePath(workspace.id, note.id), { headers, data: body });
  expect(noOp.status()).toBe(200);
  expect(await noOp.json()).toEqual({ workspace_revision: 1, note });
  const responses = await Promise.all(['Contender A', 'Contender B'].map(content => request.put(notePath(workspace.id, note.id), { headers, data: { ...body, content } })));
  expect(responses.map(response => response.status()).sort()).toEqual([200, 409]);
  const latest = await get<Note>(request, notePath(workspace.id, note.id));
  expect(latest.revision).toBe(2);
  const staleIdentical = await request.put(notePath(workspace.id, note.id), { headers, data: { ...body, content: latest.content } });
  expect(staleIdentical.status()).toBe(409);
  expect(await get<Snapshot>(request, `/api/workspaces/${workspace.id}/sync?since_revision=2`)).toMatchObject({ changed: false, notes: null, workspace: { revision: 2 } });
  expect((await request.get(notePath('w2', note.id))).status()).toBe(404);
  expect((await request.delete(notePath('w2', note.id), { headers, data: { expected_revision: 2 } })).status()).toBe(404);
  expect(await get<Note>(request, notePath(workspace.id, note.id))).toEqual(latest);
});

test('failed save and polling preserve drafts, then reconnect and retry actual persistence', async ({ page, request }) => {
  const { workspace, note } = await fixture(request, 'Network recovery');
  await open(page, workspace.id);
  await openNote(page, note.title);
  const path = `**${notePath(workspace.id, note.id)}`;
  await page.route(path, async route => {
    if (route.request().method() === 'PUT') await route.abort('failed'); else await route.continue();
  });
  await page.getByRole('textbox', { name: 'Note content', exact: true }).fill('Draft survives a failed save.');
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Draft survives a failed save.');
  expect(await get<Note>(request, notePath(workspace.id, note.id))).toMatchObject({ revision: 1, content: note.content });
  const syncPattern = `**/api/workspaces/${workspace.id}/sync?*`;
  await page.route(syncPattern, route => route.abort('failed'));
  await triggerRefresh(page);
  await expect(page.getByLabel('Synchronization status', { exact: true })).toContainText('Offline');
  await expect(page.getByText('Base revision 1', { exact: true })).toBeVisible();
  await page.unroute(path);
  await page.unroute(syncPattern);
  await triggerRefresh(page);
  await expect(page.getByLabel('Synchronization status', { exact: true })).toContainText('Synced');
  expect((await save(page)).note).toMatchObject({ revision: 2, content: 'Draft survives a failed save.' });
  await page.reload();
  await page.getByLabel('Workspace selector', { exact: true }).selectOption(workspace.id);
  await openNote(page, note.title);
  await expect(page.getByRole('textbox', { name: 'Note content', exact: true })).toHaveValue('Draft survives a failed save.');
});
