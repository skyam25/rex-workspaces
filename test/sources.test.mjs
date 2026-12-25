import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acknowledge, setParked, sourceList, track } from '../core/sources.mjs';

function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rws-sources-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'product');
  const repo = join(root, 'app');
  mkdirSync(folder);
  mkdirSync(repo);
  writeFileSync(join(folder, 'PRD.md'), 'First draft');
  writeFileSync(join(repo, 'model.sql'), 'select 1');
  return { ws: { folder, folders: [repo] }, root, repo };
}

test('track canonical files and links once without merging titles or fetching URLs', (t) => {
  const { ws, repo } = workspace(t);
  assert.deepEqual(sourceList(ws), []);
  const sql = join(repo, 'model.sql');
  symlinkSync(sql, join(ws.folder, 'model-link'));
  const source = track(ws, { path: sql, kind: 'schema', title: 'Activation', scope: 'EU' });
  assert.equal(track(ws, { path: 'model-link' }).id, source.id);
  assert.equal(track(ws, { path: 'PRD.md', title: 'Activation' }).title, 'Activation');
  const url = track(ws, { path: 'HTTPS://EXAMPLE.invalid:443/test/../notes#call' });
  assert.equal(track(ws, { path: 'https://example.invalid/notes#call' }).id, url.id);
  const list = sourceList(ws);
  assert.equal(list.length, 3);
  assert.equal(list[0].kind, 'schema');
  assert.equal(list[0].scope, 'EU');
  assert.equal(list[2].freshness, 'unverified');
  assert.equal(list[2].path, 'https://example.invalid/notes#call');
  for (const path of ['javascript:alert(1)', 'file:///tmp/doc', 'https://a:b@example.org', '.'])
    assert.throws(() => track(ws, { path }));
});

test('reject escapes on initial tracking, refresh and acknowledgement, including replaced roots', (t) => {
  const { ws, root, repo } = workspace(t);
  const outside = join(root, 'product-copy');
  mkdirSync(outside);
  writeFileSync(join(outside, 'model.sql'), 'private');
  symlinkSync(outside, join(ws.folder, 'outside'));
  for (const path of ['outside/model.sql', '../product-copy/model.sql'])
    assert.throws(() => track(ws, { path }), /inside/);
  const item = track(ws, { path: join(repo, 'model.sql') });
  renameSync(item.path, item.path + '.bak');
  symlinkSync(join(outside, 'model.sql'), item.path);
  assert.equal(sourceList(ws)[0].freshness, 'missing');
  assert.throws(() => acknowledge(ws, item.id), /missing/);
  renameSync(repo, repo + '.bak');
  symlinkSync(outside, repo);
  assert.throws(() => track(ws, { path: item.path }), /inside/);
  assert.equal(sourceList(ws)[0].freshness, 'missing');
  assert.equal(readFileSync(join(outside, 'model.sql'), 'utf8'), 'private');
});

test('review each derivative independently, rejecting stale acknowledgements of file or dependency', (t) => {
  const { ws, repo } = workspace(t);
  const prd = track(ws, { path: 'PRD.md' });
  const derived = { from: prd.id, relation: 'derived' };
  const deck = track(ws, { path: 'https://example.org/deck', ...derived });
  const model = track(ws, { path: join(repo, 'model.sql'), ...derived });
  track(ws, { path: 'https://example.org/notes', from: prd.id });
  const [before, oldDeck] = sourceList(ws);
  writeFileSync(prd.path, 'New direction');
  assert.equal(track(ws, { path: 'PRD.md' }).id, prd.id);
  const [after] = sourceList(ws);
  assert.equal(after.freshness, 'changed');
  assert.throws(() => acknowledge(ws, prd.id, before.version), /changed/);
  assert.throws(() => acknowledge(ws, deck.id, oldDeck.version), /changed/);
  acknowledge(ws, prd.id, after.version);
  assert.equal(sourceList(ws)[0].freshness, 'unchanged');
  assert.deepEqual(sourceList(ws).map((s) => s.affected), [false, true, true, false]);
  acknowledge(ws, deck.id, sourceList(ws)[1].version);
  assert.deepEqual(sourceList(ws).map((s) => s.affected), [false, false, true, false]);
  acknowledge(ws, model.id);
  assert.equal(sourceList(ws)[2].affected, false);
  const next = track(ws, { path: 'https://example.org/PRD', relation: 'supersedes', from: prd.id });
  assert.equal(prd.status, 'superseded');
  assert.equal(prd.supersededBy, next.id);
  assert.equal(next.status, 'current');
  assert.equal(sourceList(ws)[1].affected, true);
  assert.equal(sourceList(ws)[2].affected, true);
  const archivedDeck = track(ws, { path: 'https://example.org/old-deck', ...derived });
  assert.equal(sourceList(ws).at(-1).affected, true);
  acknowledge(ws, archivedDeck.id);
  assert.equal(sourceList(ws).at(-1).affected, false);
  assert.equal(readFileSync(prd.path, 'utf8'), 'New direction');
  assert.throws(() => track(ws, { path: prd.path, from: next.id, relation: 'related' }), /cycle/);
});

test('parking is reversible and preserves files, review baselines and supersession', (t) => {
  const { ws } = workspace(t);
  const prd = track(ws, { path: 'PRD.md' });
  const derived = { from: prd.id, relation: 'derived' };
  const deck = track(ws, { path: 'https://example.org/deck', ...derived });
  const initial = sourceList(ws)[1];
  const baseline = prd.baseline;
  assert.throws(() => setParked(ws, prd.id, 'false'), /boolean/);
  assert.throws(() => setParked(ws, 'unknown', true), /Unknown/);
  assert.equal(setParked(ws, prd.id, true).parked, true);
  assert.equal(sourceList(ws)[1].affected, true);
  assert.throws(() => acknowledge(ws, deck.id, initial.version), /changed/);
  assert.equal(setParked(ws, prd.id, false).parked, false);
  assert.equal(sourceList(ws)[1].affected, false);
  setParked(ws, prd.id, true);
  track(ws, { path: 'https://example.org/new-deck', ...derived });
  assert.equal(sourceList(ws)[2].affected, true);
  acknowledge(ws, deck.id, sourceList(ws)[1].version);
  assert.equal(sourceList(ws)[1].affected, false);
  setParked(ws, prd.id, false);
  assert.equal(sourceList(ws)[1].affected, true);
  const next = track(ws, { path: 'https://example.org/new', relation: 'supersedes', from: prd.id });
  setParked(ws, prd.id, true);
  setParked(ws, prd.id, false);
  assert.equal(prd.status, 'superseded');
  assert.equal(prd.supersededBy, next.id);
  assert.equal(prd.baseline, baseline);
  assert.equal(readFileSync(prd.path, 'utf8'), 'First draft');
  ws.archived = true;
  assert.throws(() => setParked(ws, prd.id, true), /Restore/);
});

test('relationships must be explicit, valid and local to a writable workspace', (t) => {
  const { ws } = workspace(t);
  const a = track(ws, { path: 'PRD.md' });
  const b = track(ws, { path: 'https://example.org/meeting' });
  assert.throws(() => track(ws, { path: b.path, from: 'unknown' }), /Unknown/);
  assert.throws(() => track(ws, { path: b.path, from: b.id }), /cycle/);
  assert.throws(() => track(ws, { path: b.path, relation: 'supersedes' }), /relation/);
  assert.throws(() => track(ws, { path: b.path, relation: 'made-up', from: a.id }), /relation/);
  assert.equal(track(ws, { path: b.path, from: a.id }).relation, 'related');
  assert.equal(ws.sources.length, 2);
  assert.throws(() => track(ws, { path: a.path, from: b.id }), /cycle/);
  assert.throws(() => acknowledge(ws, 'absent'), /Unknown/);
  ws.archived = true;
  assert.throws(() => acknowledge(ws, b.id), /Restore/);
  assert.throws(() => track(ws, { path: b.path }), /Restore/);
  assert.equal(sourceList(ws).length, 2);
});
