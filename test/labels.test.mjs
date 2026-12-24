import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { labelFor, plan } from '../rex/labels.mjs';

const id = 'window:12345678-1234-1234-1234-123456789abc';
const pane = {
  cwd: '/home/demo/projects/Atlas',
  home: '/home/demo',
  program: 'codex',
  title: 'Review changes',
};
const tab = { id, label: 'Window 56789abc', panes: [pane] };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rws-labels-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (mode, row) => plan({ mode, tabs: [row] }, dir);
}

test('sidebar refresh follows a folder change and restore re-enables automatic titles', (t) => {
  const apply = fixture(t);
  const first = apply('show', tab)[0];
  assert.equal(first.label, '~/projects/Atlas  ·  Review changes');
  const next = { ...tab, label: first.label };
  assert.deepEqual(apply('show', next), []);
  const second = apply('show', { ...next, panes: [{ ...pane, cwd: '/tmp/Beta' }] })[0];
  assert.equal(second.label, '/tmp/Beta  ·  Review changes');
  assert.equal(apply('restore', { ...tab, label: second.label })[0].label, '');
});

test('custom tab titles survive refresh and manual edits take priority over restore', (t) => {
  const apply = fixture(t);
  const original = { ...tab, label: 'Pinned' };
  const change = apply('show', original)[0];
  assert.equal(change.label, '~/projects/Atlas  ·  Pinned');
  assert.deepEqual(apply('restore', { ...tab, label: 'Manually renamed' }), []);
  assert.equal(apply('restore', { ...tab, label: change.label })[0].label, 'Pinned');
});

test('combines distinct pane paths and respects the native label limit', () => {
  assert.equal(labelFor({ panes: [] }, ''), null);
  assert.equal(
    labelFor({ panes: [pane, pane, { cwd: '/tmp' }] }, 'Notes'),
    '~/projects/Atlas + /tmp  ·  Notes',
  );
  const label = labelFor(
    { panes: [{ cwd: '/one/' + 'long/'.repeat(30) + 'Atlas' }] },
    '🧭'.repeat(140) + '\x1b[0m',
  );
  assert.ok(Array.from(label).length <= 128);
  assert.match(label, /Atlas/);
  assert.doesNotMatch(label, /[\p{Cc}\p{Cf}]/u);
});
