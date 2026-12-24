import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create, get, update, perform } from '../core/store.mjs';
import { start, change } from '../core/reviews.mjs';

function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'rws-review-'));
  const previous = process.env.RWS_HOME;
  process.env.RWS_HOME = join(tmp, 'private');
  t.after(() => {
    if (previous == null) delete process.env.RWS_HOME;
    else process.env.RWS_HOME = previous;
    rmSync(tmp, { recursive: true, force: true });
  });
  const folder = join(tmp, 'src');
  mkdirSync(folder);
  writeFileSync(join(folder, 'unit.md'), '# Overview\r\nKeep this\r\nChange me');
  return create({ name: 'Sample', folder });
}

test('review persists its own snapshot, line anchors and final feedback without sending', (t) => {
  const ws = fixture(t);
  const { id, revision } = start(ws, { type: 'review', path: 'unit.md' });
  writeFileSync(join(ws.folder, 'unit.md'), 'Replaced since review');
  change(ws, 'review.save', {
    id,
    revision,
    notes: 'Thanks',
    comments: [
      { line: 3, text: 'Rewrite' },
      { line: 2, text: 'Perfect' },
    ],
    source: 'Untrusted',
    agentId: 'injected',
    status: 'pasted',
  });
  const draft = get(ws.id).reviews[0];
  assert.equal(draft.status, 'draft');
  assert.equal(draft.agentId, null);
  assert.equal(draft.revision, 1);
  const result = change(ws, 'review.finish', { id, revision: 1 }).reviews[0];
  assert.equal(result.status, 'ready');
  assert.equal(
    result.feedback,
    'Review · unit.md\n\nLine 2 · Keep this\nPerfect\n\nLine 3 · Change me\nRewrite\n\nThanks',
  );
  assert.equal(readFileSync(join(ws.folder, 'unit.md'), 'utf8'), 'Replaced since review');
});

test('review accepts a workspace artifact snapshot directly', (t) => {
  const ws = fixture(t);
  const next = perform(ws.id, 'artifact.add', { path: join(ws.folder, 'unit.md') });
  const item = start(next, { type: 'review', artifactId: next.artifacts[0].id });
  assert.equal(item.source, '# Overview\nKeep this\nChange me');
  assert.throws(() => start(next, { type: 'review', artifactId: 'invalid' }), /artifact/i);
});

test('outside, symlink escape, binary and large documents fail without changing the workspace', (t) => {
  const ws = fixture(t);
  writeFileSync(join(ws.folder, '../other'), 'Private');
  symlinkSync('../other', join(ws.folder, 'outside'));
  writeFileSync(join(ws.folder, 'binary'), Buffer.from([0x80, 0x00]));
  writeFileSync(join(ws.folder, 'big'), 'x'.repeat(262145));
  writeFileSync(join(ws.folder, 'long'), '\n'.repeat(5000));
  for (const path of ['../other', 'outside', 'big', 'long', 'binary', '.']) {
    assert.throws(() => start(ws, { type: 'review', path }), /inside|UTF-8|regular|exceeds|lines/);
  }
  assert.deepEqual(get(ws.id).reviews, []);
});

test('corrupted comments and concurrent edits cannot erase a draft', (t) => {
  const ws = fixture(t);
  const { id, revision } = start(ws, { type: 'review', path: 'unit.md' });
  for (const comments of [
    [{ line: 4, text: 'Out of bounds' }],
    [{ line: 1, text: '' }],
    [
      { line: 1, id: 'a', text: 'Good' },
      { line: 2, id: 'a', text: 'Duplicate' },
    ],
  ]) {
    assert.throws(() => change(ws, 'review.save', { id, revision, comments }), /comment/i);
  }
  change(ws, 'review.save', { id, revision, notes: 'Keep' });
  assert.throws(() => change(ws, 'review.finish', { id, revision, notes: 'Overwrite' }), /changed/);
  assert.equal(get(ws.id).reviews[0].notes, 'Keep');
});

test('question keeps the original recipient, can reopen, locks once pasted', (t) => {
  const ws = fixture(t);
  const agent = { id: 'abc', tool: 'codex', blockId: 'b', sessionId: 's', threadId: 't', pid: 1 };
  assert.throws(() => start(ws, { type: 'ask', question: 'Why?', agentId: agent.id }), /registered/);
  update(ws.id, (w) => w.agents.push(agent));
  const { id, revision } = start(ws, { type: 'ask', question: 'Why?', agentId: agent.id });
  update(ws.id, (w) => {
    w.agents[0].pid = 2;
  });
  assert.throws(() => change(ws, 'review.finish', { id, revision }), /answer/);
  const ready = change(ws, 'review.finish', { id, revision, notes: 'Speed' }).reviews[0];
  assert.equal(ready.feedback, 'Question\nWhy?\n\nAnswer\nSpeed');
  assert.deepEqual(ready.recipient, agent);
  const draft = change(ws, 'review.reopen', { id, revision: 1 }).reviews[0];
  assert.equal(draft.feedback, undefined);
  assert.equal(draft.notes, 'Speed');
  update(ws.id, (w) => {
    w.reviews[0].status = 'pasted';
  });
  assert.throws(() => change(ws, 'review.reopen', { id, revision: 2 }), /locked/);
});

test('sketch rejects SVG payloads and saves only validated strokes as a private file', (t) => {
  const ws = fixture(t);
  const { id, revision } = start(ws, { type: 'sketch', title: '<script>' });
  const stroke = {
    color: '#22352e',
    points: [
      [3, 4],
      [20, 9],
    ],
  };
  for (const bad of [
    { ...stroke, color: '"><script>' },
    { ...stroke, points: [[3, '4']] },
    { ...stroke, points: [[1000, 0]] },
  ]) {
    assert.throws(() => change(ws, 'review.finish', { id, revision, strokes: [bad] }), /Invalid/);
  }
  const ready = change(ws, 'review.finish', { id, revision, strokes: [stroke], notes: 'Near the title' })
    .reviews[0];
  assert.match(ready.feedback, /\.svg\n\nNear the title/);
  const svg = readFileSync(ready.sketchPath, 'utf8');
  assert.match(svg, /points="3,4 20,9"/);
  assert.doesNotMatch(svg, /<script>/);
  assert.equal(statSync(ready.sketchPath).mode & 0o077, 0);
});
