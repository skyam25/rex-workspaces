import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { render } from '../core/panel.mjs';

const workspace = {
  name: 'Website',
  tasks: [
    { id: 'a', title: 'Publish', status: 'done' },
    { id: 'b', title: 'Review contrast', status: 'waiting' },
    { id: 'c', title: 'Check mobile', status: 'doing' },
  ],
  agents: [{ id: 'agent', tool: 'codex', threadId: 'abc', blockId: 'block-1' }],
  reviews: [{ id: 'review', title: 'Checkout', notes: 'Use a lighter blue', status: 'ready' }],
  note: 'Remember to check the trial experience.',
};

test('render groups waiting tasks first and preserves selection across refreshes', () => {
  const first = render(workspace);
  assert.equal(first.selected.id, 'b');
  assert.deepEqual(
    first.visible.map((item) => item.id),
    ['b', 'c', 'a'],
  );
  assert.match(first.text, /Waiting 1/);
  assert.equal(render(workspace, { selectedId: 'a' }).selected.title, 'Publish');
  assert.doesNotMatch(render({ ...workspace, archived: true }).text, /x Done/);
});

test('all four views fit narrow splits and keep selected rows visible while scrolling', () => {
  const small = render(workspace, { view: 2 }, 14, 7);
  assert.equal(small.visible.map((row) => row.title).join(''), workspace.note);
  assert.match(render(workspace, { view: 1 }).text, /codex abc/);
  assert.match(render(workspace, { view: 3 }).text, /Use a lighter blue/);
  const tasks = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    status: 'todo',
    title: 'Task ' + i,
  }));
  const scrolled = render({ ...workspace, tasks }, { selectedId: '82' }, 16, 9);
  assert.match(scrolled.text, /> Task 82/);
  assert.equal(scrolled.text.split('\n').length, 9);
  assert.ok(scrolled.text.split('\n').every((row) => row.length < 16));
});

test('user-provided control sequences cannot affect the terminal', () => {
  const title = '\x1b[2J\x1b]8;;bad\x07Visit\x1b]8;;\x07\u009b\u202e\nsecret';
  const ws = { ...workspace, name: title, tasks: [{ id: 'x', title, detail: title, status: 'todo' }] };
  const plain = render(ws).text;
  assert.doesNotMatch(plain, /[\u001b\u0007\u009b\u202e]/);
  assert.equal(stripVTControlCharacters(render(ws, {}, 80, 24, true).text), plain);
});
