import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { render, shortcut } from '../core/panel.mjs';

const workspace = {
  id: 'fixture',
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

test('Project shows current work, changed inputs and pointers to existing conversations', () => {
  const ws = {
    ...workspace,
    decisions: [
      { id: 'old', text: 'Ship Monday', supersededBy: 'new' },
      { id: 'new', text: 'Ship Tuesday', sourceId: 'doc', line: 12 },
    ],
    sources: [
      { id: 'doc', title: 'Meeting', freshness: 'changed' },
      { id: 'deck', title: 'Deck', affected: true, changedInputs: ['doc'] },
      { id: 'old', title: 'Retired', freshness: 'missing', status: 'superseded' },
      { id: 'p', title: 'Parked', freshness: 'changed', parked: true },
      { id: 'out', title: 'Sent', freshness: 'changed', delivered: true },
    ],
    conversations: [{ tool: 'codex', threadId: 'chat123', title: 'Plan rollout' }],
  };
  const { text, selected } = render(ws, {}, 32, 24);
  assert.equal(selected.detail, 'Meeting · line 12');
  assert.match(text, /0 Project/);
  assert.match(text, /Ship Tuesday/);
  assert.match(text, /Check sources 2 of 3/);
  assert.match(text, /Changed · Meeting/);
  assert.match(text, /Input · Deck/);
  assert.match(text, /Open tasks 2/);
  assert.match(text, /Plan rollout/);
  assert.match(text, /Registered agents 1/);
  assert.match(text, /o Dashboard c Catch-up/);
  assert.doesNotMatch(text, /Monday|Publish|Retired|Parked|Sent/);
  assert.equal(render(ws, { selectedId: 'source:deck' }).selected.detail, 'Check Meeting');
  assert.ok(text.split('\n').every((row) => row.length < 32));
  assert.doesNotMatch(render({ ...ws, archived: true }).text, /Dashboard|Catch-up|n Add/);
});

test('shortcuts target only this project and require an explicit catch-up mode', () => {
  const calls = [], state = {};
  const send = (key, ws = workspace) => shortcut(ws, state, key, (request) => calls.push(request));
  send('c');
  assert.match(render(workspace, state).text, /b Brief only r Review/);
  send('o');
  send('escape');
  assert.equal(calls.length, 0);
  for (const key of 'ocbcr') send(key);
  assert.deepEqual(calls, [
    { action: 'rex.dashboard', id: 'fixture' },
    { action: 'rex.catch-up', id: 'fixture', data: { mode: 'brief' } },
    { action: 'rex.catch-up', id: 'fixture', data: { mode: 'review' } },
  ]);
  for (const key of 'ocr') assert.equal(send(key, { ...workspace, archived: true }), false);
  shortcut(workspace, state, 'o', () => { throw Error('No dashboard'); });
  assert.match(render(workspace, state).text, /No dashboard/);
});

test('render groups waiting tasks first and preserves selection across refreshes', () => {
  const first = render(workspace, { view: 1 });
  assert.equal(first.selected.id, 'b');
  assert.deepEqual(
    first.visible.map((item) => item.id),
    ['b', 'c', 'a'],
  );
  assert.match(first.text, /Waiting 1/);
  assert.equal(render(workspace, { view: 1, selectedId: 'a' }).selected.title, 'Publish');
  assert.doesNotMatch(render({ ...workspace, archived: true }, { view: 1 }).text, /x Done/);
});

test('all five views fit narrow splits and keep selected rows visible while scrolling', () => {
  const small = render(workspace, { view: 3 }, 14, 7);
  assert.equal(small.visible.map((row) => row.title).join(''), workspace.note);
  assert.match(render(workspace, { view: 2 }).text, /codex abc/);
  assert.match(render(workspace, { view: 4 }).text, /Use a lighter blue/);
  const tasks = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    status: 'todo',
    title: 'Task ' + i,
  }));
  const scrolled = render({ ...workspace, tasks }, { view: 1, selectedId: '82' }, 16, 9);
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
