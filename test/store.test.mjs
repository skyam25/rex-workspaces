import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { artifactPath, create, get, home, list, perform, search, update } from '../core/store.mjs';
import { migrate, preview } from '../core/import.mjs';

function area(t) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'rws-store-')));
  const old = process.env.RWS_HOME;
  process.env.RWS_HOME = join(temp, 'rws');
  t.after(() => {
    if (old === undefined) delete process.env.RWS_HOME;
    else process.env.RWS_HOME = old;
    rmSync(temp, { recursive: true, force: true });
  });
  const folder = join(temp, 'my project');
  mkdirSync(folder);
  return { folder, temp, root: join(temp, 'old') };
}

function save(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
}

test('persist, edit, search, archive and restore workspace data, preserving extensions', (t) => {
  const { folder } = area(t);
  assert.deepEqual(list(), []);
  assert.equal(existsSync(home()), false);
  const { id } = create({ folder });
  assert.equal(get(id).name, 'my project');
  update(id, (ws) => {
    ws.extra = { theme: 'autumn' };
    ws.agents.push({ id: 'a', tool: 'codex', threadId: 'abc' });
    ws.reviews.push({ id: 'r', title: 'Draft', comments: [{ text: 'Spelling' }] });
  });
  const task = perform(id, 'task.add', { title: 'Revise draft' }).tasks[0];
  perform(id, 'task.edit', { id: task.id, status: 'waiting', detail: 'Check contrast' });
  perform(id, 'rename', { name: 'Release plan' });
  perform(id, 'decision.add', { text: 'Ship this week' });
  perform(id, 'note.set', { text: 'We are nearly there' });
  assert.equal(perform(id, 'archive', { archived: true }).archived, true);
  assert.equal(list()[0].name, 'Release plan');
  assert.equal(perform(id, 'archive', { archived: false }).archived, false);
  assert.equal(get(id).extra.theme, 'autumn');
  for (const [query, kind] of [
    ['DRAFT contrast waiting', 'task'],
    ['week', 'decision'],
    ['Nearly', 'note'],
    ['abc Codex', 'agent'],
    ['spelling', 'review'],
  ])
    assert.deepEqual(
      search(id, query).map((hit) => hit.kind),
      [kind],
    );
});

test('failed updates roll back and invalid inputs do not corrupt the workspace', (t) => {
  const { folder } = area(t);
  assert.throws(() => create({ folder: join(folder, 'missing') }));
  assert.throws(() => create({ folder, name: '  ' }));
  assert.deepEqual(list(), []);
  const original = create({ folder });
  const { id } = original;
  assert.throws(() => get('../'));
  assert.throws(() => perform(id, 'archive', { archived: 'false' }));
  assert.throws(() => perform(id, 'task.add', { title: 'Task', status: 'oops' }));
  assert.throws(() => perform(id, 'task.edit', { id: 'missing', status: 'done' }));
  assert.throws(
    () =>
      update(id, (ws) => {
        ws.name = 'change';
        throw Error('abort');
      }),
    /abort/,
  );
  assert.throws(() =>
    update(id, (ws) => {
      ws.id = 'other';
    }),
  );
  assert.deepEqual(get(id), original);
});

test('simultaneous CLI writers never drop a task', async (t) => {
  const { folder } = area(t);
  const { id } = create({ folder });
  const module = new URL('../core/store.mjs', import.meta.url).href;
  await Promise.all(
    Array.from({ length: 6 }, (_, n) =>
      promisify(execFile)(process.execPath, [
        '--input-type=module',
        '-e',
        'import {perform} from ' +
          JSON.stringify(module) +
          ';for(let i=0;i<8;i++)perform(process.argv[1],"task.add",{title:process.argv[2]+"-"+i})',
        id,
        String(n),
      ]),
    ),
  );
  assert.equal(new Set(get(id).tasks.map((task) => task.title)).size, 48);
});

test('artifact snapshots stay private, independent and confined', (t) => {
  const { folder } = area(t);
  const { id } = create({ folder });
  const path = save(join(folder, 'guide.md'), 'preserved');
  const ws = perform(id, 'artifact.add', { path });
  const item = ws.artifacts[0];
  save(path, 'changed');
  assert.equal(readFileSync(artifactPath(ws, item.id), 'utf8'), 'preserved');
  assert.equal(statSync(item.path).mode & 0o777, 0o600);
  assert.equal(search(id, 'guide')[0].kind, 'artifact');
  item.path = path;
  assert.throws(() => artifactPath(ws, item.id));
  symlinkSync(path, join(folder, 'link'));
  assert.throws(() => perform(id, 'artifact.add', { path: join(folder, 'link') }));
  assert.throws(() => perform(id, 'artifact.add', { path: folder }));
  assert.equal(get(id).artifacts.length, 1);
});

test('preview and import version 1 HWS archives once, copying memory, tasks and bundles', (t) => {
  const { folder, root, temp } = area(t);
  const id = 'spc123456';
  const state = join(root, 'workspaces', id);
  const bundle = join(state, 'artifacts', 'a1');
  const own = join(folder, '.herdr-workspace', 'old-name-123456');
  const manifest = save(join(state, 'workspace.json'), {
    id,
    version: 1,
    name: 'Renamed',
    storeName: 'Old name',
    folder,
    archived: { at: 1 },
    agents: [{ tool: 'codex', session: 'past', terminal: 't1' }],
    artifacts: [
      { id: 'a1', type: 'board', title: 'Sketch', path: bundle },
      { id: 'a2', type: 'file', path: save(join(temp, 'other.md'), 'outside') },
    ],
  });
  save(join(bundle, 'board.excalidraw'), '{}');
  save(join(bundle, 'prompt.md'), 'Fix this');
  save(join(root, 'todos', id + '.json'), {
    items: [
      {
        id: 'first',
        title: 'Earlier task',
        column: 'doing',
        report: 'Ready',
        terminal: 't1',
        replies: [{ question: 'When?', answer: 'Monday' }],
      },
      { id: 'old', title: 'Old task', archived: true },
    ],
  });
  save(join(own, 'CURRENT.md'), 'Current context');
  save(
    join(own, 'decisions', 'decisions.md'),
    '# Decisions\n## D-002 · 2026-10-01 · Merge\n\nApproved\n',
  );
  const original = readFileSync(manifest);
  assert.equal(preview(root)[0].archived, true);
  assert.equal(existsSync(home()), false);
  const ws = migrate(id, root);
  assert.equal(ws.note, 'Current context');
  assert.equal(ws.archived, true);
  assert.equal(ws.agents.length, 0);
  assert.equal(ws.sessionId, null);
  assert.equal(ws.source.sessions[0].session, 'past');
  assert.equal(ws.tasks.length, 1);
  assert.equal(ws.tasks[0].status, 'doing');
  assert.equal(ws.tasks[0].detail, 'Ready\n\nWhen?\nMonday');
  assert.equal(ws.tasks[0].terminal, undefined);
  assert.equal(ws.source.archivedTasks[0].id, 'old');
  assert.equal(search(ws.id, 'past')[0].kind, 'session');
  assert.equal(ws.decisions[0].text, 'Merge\n\nApproved');
  assert.equal(ws.importWarnings.length, 1);
  assert.equal(ws.artifacts.length, 2);
  assert.ok(ws.artifacts.every((item) => artifactPath(ws, item.id).startsWith(home())));
  perform(ws.id, 'note.set', { text: 'Local edits' });
  assert.equal(migrate(id, root).note, 'Local edits');
  assert.equal(list().length, 1);
  assert.deepEqual(readFileSync(manifest), original);
  assert.equal(readFileSync(join(own, 'CURRENT.md'), 'utf8'), 'Current context');
});

test('custom homes, read-only place overrides and damaged task boards', (t) => {
  const { folder, root, temp } = area(t);
  const id = 'sp112';
  const alt = join(temp, 'notes');
  save(join(root, 'workspaces', id, 'workspace.json'), {
    version: 1,
    id,
    name: 'One',
    folder,
    home: alt,
    places: { decisions: { writer: 'other', path: 'private.md' } },
  });
  save(join(root, 'settings.json'), { places: { current: 'weekly.md' } });
  save(join(alt, 'weekly.md'), 'Weekly');
  const tasks = save(join(root, 'todos', id + '.json'), '{}');
  assert.throws(() => migrate('../', root), /Invalid/);
  assert.throws(() => migrate(id, root), /Damaged/);
  save(tasks, { items: [] });
  const ws = migrate(id, root);
  assert.equal(ws.note, 'Weekly');
  assert.match(ws.importWarnings[0], /other/);
  symlinkSync(root, join(temp, 'alias'));
  process.env.RWS_HOME = join(temp, 'alias', 'nested');
  assert.throws(() => migrate(id, root), /outside HWS state/);
  assert.equal(existsSync(join(root, 'nested')), false);
});

test('reconnect a moved project at import without creating the missing folder', (t) => {
  const { folder, root, temp } = area(t);
  const original = join(temp, 'gone');
  const id = 'project1';
  const originalFile = join(original, 'docs', 'plan.md');
  save(join(root, 'workspaces', id, 'workspace.json'), {
    id,
    version: 1,
    name: 'Alpha',
    folder: original,
    artifacts: [{ id: 'file1', type: 'file', path: originalFile }],
    places: { current: 'note.md' },
  });
  save(join(folder, 'docs', 'plan.md'), 'Recovered');
  save(join(folder, 'note.md'), 'Moved');
  assert.equal(preview(root)[0].available, false);
  const ws = migrate(id, root, folder);
  assert.equal(ws.note, 'Moved');
  assert.equal(ws.source.originalFolder, original);
  assert.equal(ws.artifacts.length, 1);
  assert.equal(readFileSync(artifactPath(ws, ws.artifacts[0].id), 'utf8'), 'Recovered');
  assert.equal(existsSync(original), false);
});

test('standalone imports require an explicit work directory', (t) => {
  const { folder, root, temp } = area(t);
  const id = 'standalone';
  save(join(root, 'workspaces', id, 'workspace.json'), {
    id,
    name: 'Unfiled',
    version: 1,
    kind: 'standalone',
    folder: temp,
  });
  assert.throws(() => migrate(id, root), /--folder/);
  assert.equal(migrate(id, root, folder).folder, folder);
});
