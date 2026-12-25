import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create, get, list, update } from '../core/store.mjs';
import { setSession, unlink } from '../rex/sessions.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'rws-links-'));
  const prior = process.env.RWS_HOME;
  process.env.RWS_HOME = join(root, 'state');
  t.after(() => {
    if (prior === undefined) delete process.env.RWS_HOME;
    else process.env.RWS_HOME = prior;
    rmSync(root, {recursive:true, force:true});
  });
  return {name:'Operations',folder:root};
}

test('same-folder workspaces stay independent and duplicate links roll back', t => {
  const input = fixture(t);
  const a = create(input);
  const b = create(input);
  const claim = w => setSession(w, 'first', 'local');
  update(a.id, claim);
  assert.equal(get(b.id).sessionId, null);
  assert.throws(() => update(b.id, claim), /already linked/);
  assert.throws(() => create(input, claim), /already linked/);
  assert.equal(list().length, 2);
  assert.throws(() => unlink(a.id, {previous:'other'}), /link changed/);
  assert.equal(get(a.id).sessionId, 'first');
  unlink(a.id, {previous:'first'});
  assert.equal(update(b.id, claim).sessionId, 'first');
});

test('reopening keeps live targets, unlinking keeps history but retires agent and view targets', t => {
  const input = fixture(t);
  const ws = create(input, w => {
    setSession(w, 'first', 'local');
    w.agents = [{tool:'codex',threadId:'prior',blockId:'pane',registeredAt:123}];
    w.note = 'Keep the shared runbook';
    w.lastLaunch = {blockId:'pane'};
    w.dashboardBlockId = 'dashboard';
    w.panelBlockId = 'panel';
    w.dashboardProcess = {pid:1};
    w.panelProcess = {pid:2};
  });
  const same = update(ws.id, w => setSession(w, 'first', 'local'));
  assert.equal(same.agents.length, 1);
  assert.equal(same.dashboardBlockId, 'dashboard');
  const detached = unlink(ws.id, {previous:'first'});
  assert.equal(detached.sessionId, null);
  assert.equal(detached.note, ws.note);
  assert.equal(detached.conversations[0].threadId, 'prior');
  assert.deepEqual(detached.agents, []);
  for (const key of ['lastLaunch','dashboardBlockId','panelBlockId','dashboardProcess','panelProcess'])
    assert.equal(Object.hasOwn(detached,key), false);
});
