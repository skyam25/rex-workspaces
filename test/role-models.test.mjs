import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { launchSelection, resolveModel, setRoleModel } from '../core/models.mjs';
import { launch } from '../rex/adapter.mjs';

test('role preferences survive serialization and explicit launches leave them alone', () => {
  const ws = {};
  assert.deepEqual(setRoleModel(ws, 'research', 'gpt-6.1-terra'), { research: 'gpt-6.1-terra' });
  setRoleModel(ws, 'release-review', 'gpt-6.2-sol');
  const saved = JSON.parse(JSON.stringify(ws));
  assert.equal(resolveModel(saved), undefined);
  assert.equal(resolveModel(saved, { role: 'design' }), undefined);
  assert.equal(resolveModel(saved, { role: 'research', model: 'provider/demo' }), 'provider/demo');
  assert.equal(resolveModel(saved, { role: 'research' }), 'gpt-6.1-terra');
  assert.equal(resolveModel({}, { model: 'demo-v3' }), 'demo-v3');
  assert.deepEqual(setRoleModel(saved, 'research', null), { 'release-review': 'gpt-6.2-sol' });
  assert.equal(resolveModel(saved, { role: 'research' }), undefined);
  assert.deepEqual(setRoleModel(saved, 'release-review', ''), {});
});

test('validate stored preferences and launch overrides before creating a terminal', () => {
  const ws = { agentModels: { review: 'gpt-6.2-sol' } };
  for (const role of [null, '', 5, '__proto__', 'constructor', 'bad role', 'a'.repeat(41)])
    assert.throws(() => setRoleModel(ws, role, 'demo'), /role/);
  for (const model of ['--help', 'a b', 'a\nb', 'a;exit', 'a$(test)', 'x'.repeat(129), 0, ['m']]) {
    assert.throws(() => setRoleModel(ws, 'review', model), /model ID/);
    assert.throws(() => launch(ws, 'codex', undefined, { model }), /model ID/);
    assert.throws(() => resolveModel({ agentModels: { review: model } }, { role: 'review' }), /model ID/);
  }
  assert.throws(() => setRoleModel({ archived: true }, 'review', null), /Restore/);
  assert.deepEqual(ws.agentModels, { review: 'gpt-6.2-sol' });
  assert.deepEqual(launchSelection(ws, 'claude', { role: 'review' }), { role: 'review' });
  assert.deepEqual(launchSelection(ws, 'claude', { model: 'sonnet' }), {model:'sonnet'});
  assert.throws(() => launchSelection(ws, 'opencode', { model: 'unsupported' }), /OpenCode settings/);
});

test('Rex passes the role in the environment and a single Codex model argument', (t) => {
  const session = 'session:01a2a73e-c871-761e-b542-e485f997a7dd';
  const block = 'block:01a2a73e-c872-7b08-b2d7-8c45f96639f7';
  const ws = { id: 'w', name: 'Sprint', folder: process.cwd(), agentModels: { review: 'gpt-6.2-sol' } };
  let run;
  const stub = t.mock.method(childProcess, 'spawnSync', (_, args) => {
    if (args[1] === 'run') run = args;
    const reply = {
      server: { instance_id: 'i', host_id: 'h', you: { transport: 'unix' } },
      new: { session_id: session },
      run: { block_ids: [block] },
      block: { last_exit: null },
    }[args[1]];
    assert.ok(reply);
    return { status: 0, stdout: JSON.stringify(reply) };
  });
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
  const flags = () => run.slice(run.indexOf('--') + 2);
  assert.equal(launch(ws, 'codex', ws.folder, { role: 'review' }).model, 'gpt-6.2-sol');
  assert.ok(run.includes('RWS_ROLE=review'));
  assert.deepEqual(flags(), ['--no-daemon', '--model', 'gpt-6.2-sol']);
  launch(ws, 'codex', ws.folder, { role: 'review', model: 'gpt-6.3-astra' });
  assert.deepEqual(flags(), ['--no-daemon', '--model', 'gpt-6.3-astra']);
  launch(ws, 'codex');
  assert.deepEqual(flags(), ['--no-daemon']);
  assert.ok(!run.some((v) => v.startsWith('RWS_ROLE=')));
  launch(ws, 'claude');
  assert.deepEqual(flags(), []);
});
