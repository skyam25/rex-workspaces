import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { folder, group, snapshot, pickerRows, focus } from '../rex/tabs.mjs';
import { lines } from '../core/tabs.mjs';

const pane = {
  sessionId: 's1',
  windowId: 'w1',
  blockId: 'b1',
  tab: 'Window cafe0123',
  tabIndex: 1,
  paneIndex: 1,
  program: 'codex',
  title: 'Fix picker',
  label: 'shell',
  state: 'idle',
  session: 'Demo',
  hostId: 'local',
  home: '/home/test',
  cwd: '/home/test/Projects/Atlas',
};
const data = { hostId: 'local', instance: 'one', panes: [pane] };

test('abbreviates home only at path boundaries on Unix and Windows', () => {
  assert.equal(folder('/Users/example', '/Users/ex'), '/Users/example');
  assert.equal(folder('/home/me', '/home/me'), '~');
  assert.equal(folder('C:\\Users\\Me\\Tools', 'C:\\Users\\Me'), '~\\Tools');
  assert.equal(folder('/', '/home/me'), '/');
  assert.equal(folder(undefined, '/home/me'), 'Folder unavailable');
});

test('same-folder panes retain their positions, titles, and distinct targets', () => {
  const host = group('', {
    ...data,
    panes: [
      pane,
      { ...pane, blockId: 'b2', paneIndex: 2 },
      { ...pane, blockId: 'b3', cwd: null, program: 'file', label: 'View', tab: 'Docs' },
      { ...pane, label: 'RWS folders', program: 'node' },
    ],
  });
  assert.equal(host.folders.length, 2);
  assert.equal(host.folders[0].name, '~/Projects/Atlas');
  assert.equal(host.folders[0].panes.length, 2);
  const { rows, targets } = pickerRows([host]);
  assert.match(rows[0].subtitle, /codex.*Fix picker.*Demo.*1\.1/);
  assert.match(rows[1].subtitle, /1\.2/);
  assert.match(rows[2].subtitle, /View.*Docs/);
  assert.equal(rows[0].detail, 'idle');
  assert.equal(targets[Number(rows[1].id) - 1].blockId, 'b2');
  assert.equal(targets[1].instance, 'one');
  assert.equal(rows.at(-1).id, 'refresh');
});

test('one unreachable host never hides other hosts and skipped hosts wait for retry', async () => {
  const seen = [];
  const hosts = await snapshot({
    skip: new Set(['skip']),
    read: async (name) => {
      seen.push(name);
      if (!name) return { ...data, servers: ['down', 'studio', 'skip', 'studio', 'empty'] };
      if (name === 'down') throw Error('unreachable');
      if (name === 'empty') return { panes: {} };
      return { ...data, panes: [{ ...pane, reported: true }] };
    },
  });
  assert.deepEqual(seen, ['', 'down', 'studio', 'empty']);
  assert.equal(hosts[1].unavailable, true);
  assert.equal(hosts[3].unavailable, true);
  assert.equal(hosts[4].folders.length, 0);
  const { rows, targets } = pickerRows(hosts);
  assert.equal(targets[1].host, 'studio');
  assert.match(rows[1].detail, /Reported/);
  assert.match(rows.at(-1).subtitle, /down, skip/);
  await assert.rejects(focus({}), /Incomplete/);
});

test('a narrow panel shows the folder tail and strips terminal controls', () => {
  const host = group('', {
    ...data,
    panes: [{ ...pane, cwd: '/long/project/path/to/Atlas', title: '\x1b[2Jhide\n\u202e' }],
  });
  const plain = lines([host], 18, false);
  assert.match(plain[1], /Atlas$/);
  assert.ok(plain.every((s) => s.length <= 18));
  assert.doesNotMatch(lines([host], 100, false).join(''), /[\p{Cc}\p{Cf}]/u);
  assert.deepEqual(lines([host], 18, true).map(stripVTControlCharacters), plain);
});
