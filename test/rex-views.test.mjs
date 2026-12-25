import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { launchView, showDashboard, showPanel } from '../rex/adapter.mjs';

function fixture(t) {
  const sessionId = 'session:' + randomUUID();
  const ws = { sessionId, hostId: 'local', id: 'w', folder: process.cwd() };
  const rex = { instance: 'one', windows: [], runs: [], labels: [], focused: [], processes: {} };
  const json = (value) => ({ status: 0, stdout: JSON.stringify(value) });
  const fail = () => ({ status: 1, stderr: 'disconnected' });
  const stub = t.mock.method(childProcess, 'spawnSync', (_, [flag, cmd, ...args], options) => {
    assert.equal(flag, '--autostart=false');
    if (cmd === 'server')
      return json({ host_id: 'local', instance_id: rex.instance, you: { transport: 'unix' } });
    assert.ok(args.includes(sessionId));
    if (cmd === 'run') {
      rex.runs.push(args);
      const id = 'block:' + randomUUID();
      const windowId = 'window:' + randomUUID();
      const blocks = [{
        block_id: id, label: args[args.indexOf('--label') + 1], creator_name: 'com.superlogical.terminal',
      }];
      if (rex.shared) blocks.push({ block_id: 'block:' + randomUUID() });
      rex.windows.push({
        window_id: windowId,
        label: rex.initialLabel ?? 'Window ' + windowId.slice(-8),
        layers: [{ blocks }],
      });
      const child = {
        pid: 100 + rex.runs.length, name: 'node', script: args[args.indexOf('--') + 2], cwd: ws.folder,
      };
      rex.processes[id] = { child, foreground: child, last_exit: null };
      return json({ block_ids: [id] });
    }
    if (cmd === 'session' && args[0] === 'inspect')
      return json({ session_id: sessionId, windows: rex.windows });
    if (cmd === 'block' && args[0] === 'ls')
      return json({ blocks: rex.windows.flatMap((tab) => tab.layers[0].blocks.map(
        (block) => ({ ...block, window_id: tab.window_id }),
      )) });
    if (cmd === 'block' && args[0] === 'call') {
      assert.equal(args.at(-1), 'process');
      if (rex.failProcess) return fail();
      if (rex.starting) {
        rex.starting = false;
        rex.windows.at(-1).label = 'My planning tab';
        return json({ child: null, foreground: null });
      }
      return json(rex.processes[args.at(-2)]);
    }
    if (cmd === 'focus') {
      if (rex.closeOnFocus) {
        rex.windows = [];
        return fail();
      }
      rex.focused.push(args.at(-1));
      return json({});
    }
    if (cmd === 'api') {
      assert.deepEqual(args, ['call', '-s', sessionId, 'session.set_window_label', '-']);
      const change = JSON.parse(options.input);
      rex.labels.push(change);
      if (rex.noLabelSupport) return fail();
      rex.windows.find((w) => w.window_id === change.window_id).label = change.label;
      return json({ revision: 9 });
    }
    assert.fail('Unexpected Rex method: ' + cmd);
  });
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
  function show(key, split = false) {
    const result = key === 'panel' ? showPanel(ws, split) : showDashboard(ws);
    ws[key + 'BlockId'] = result.blockId;
    return result;
  }
  return { rex, ws, show };
}

test('the in-Rex dashboard reuses its verified tab and preserves a later rename', (t) => {
  const { rex, ws, show } = fixture(t);
  const target = show('dashboard');
  assert.deepEqual(rex.runs[0].slice(-3), ['dashboard', 'w', '--rexweb']);
  assert.deepEqual(rex.labels, [{ window_id: target.windowId, label: 'RWS Dashboard' }]);
  rex.windows[0].label = 'Planning';
  assert.deepEqual(showDashboard(structuredClone(ws)), target);
  assert.equal(rex.windows[0].label, 'Planning');
  assert.deepEqual(rex.focused, [target.blockId]);
  assert.equal(rex.runs.length, 1);
  launchView(ws, 'dashboard');
  assert.deepEqual(rex.runs[1].slice(-3), ['dashboard', 'w', '--open']);
  assert.equal(ws.dashboardBlockId, target.blockId);
});

test('a split panel keeps its parent name, then a closed panel reopens in a named tab', (t) => {
  const { rex, ws, show } = fixture(t);
  const first = show('panel', true);
  assert.ok(rex.runs[0].includes('--split=right'));
  assert.deepEqual(show('panel'), first);
  delete ws.panelProcess;
  assert.deepEqual(show('panel'), first); // legacy panel with verified script and cwd
  assert.equal(rex.labels.length, 0);
  rex.windows = [];
  const second = show('panel');
  assert.notEqual(second.blockId, first.blockId);
  assert.deepEqual(rex.labels, [{ window_id: second.windowId, label: 'RWS Panel' }]);
  assert.deepEqual(show('panel'), second);
  assert.equal(rex.runs.length, 2);
});

for (const key of ['panel', 'dashboard']) {
  test(key + ' never focuses a replaced or exited process, including another Node script', (t) => {
    const { rex, show } = fixture(t);
    let target = show(key);
    for (const change of [
      (p) => p.child.pid++,
      (p) => { p.child.name = 'zsh'; },
      (p) => { p.child.script = '/unrelated/tool.js'; },
      (p) => { p.last_exit = { code: 0 }; },
      () => { rex.instance = 'two'; },
    ]) {
      change(rex.processes[target.blockId]);
      const next = show(key);
      assert.notEqual(next.blockId, target.blockId);
      target = next;
    }
    assert.deepEqual(rex.focused, []);
  });
}

test('a transient failure does not duplicate a live tab, but a close while focusing recovers', (t) => {
  const { rex, show } = fixture(t);
  const first = show('dashboard');
  rex.failProcess = true;
  assert.throws(() => show('dashboard'), /disconnected/);
  assert.equal(rex.runs.length, 1);
  rex.failProcess = false;
  rex.closeOnFocus = true;
  assert.notEqual(show('dashboard').blockId, first.blockId);
  assert.equal(rex.runs.length, 2);
});

test('a delayed first process snapshot does not lose a rename during startup', (t) => {
  const { rex, show } = fixture(t);
  rex.starting = true;
  const target = show('dashboard');
  assert.equal(rex.windows.at(-1).label, 'My planning tab');
  assert.deepEqual(show('dashboard'), target);
  assert.equal(rex.runs.length, 1);
  assert.equal(rex.labels.length, 0);
});

test('custom and shared tabs keep their names. Unsupported labels do not break reuse', (t) => {
  const { rex, show } = fixture(t);
  rex.initialLabel = 'Planning';
  show('panel');
  rex.initialLabel = null;
  rex.shared = true;
  show('dashboard');
  assert.equal(rex.labels.length, 0);
  rex.windows = [];
  rex.shared = false;
  rex.noLabelSupport = true;
  const target = show('dashboard');
  assert.deepEqual(show('dashboard'), target);
  assert.equal(rex.labels.length, 1);
});

test('a changed host or archived workspace blocks reuse', (t) => {
  const { rex, ws, show } = fixture(t);
  show('dashboard');
  ws.hostId = 'another host';
  assert.throws(() => show('dashboard'), /different Rex host/);
  ws.archived = true;
  assert.throws(() => show('dashboard'), /Restore/);
  assert.deepEqual(rex.focused, []);
  assert.equal(rex.runs.length, 1);
});
