import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import {
  agentExecutable,
  status,
  open,
  launch,
  capture,
  register,
  deliver,
  sessionForBlock,
  launchView,
  openFileBlock,
} from '../rex/adapter.mjs';
import { onStart } from '../integrations/session-start.mjs';
import { dispatch, register as registerAgent } from '../core/actions.mjs';
import { create } from '../core/store.mjs';

const sessionId = 'session:01a2a73e-c871-761e-b542-e485f997a7dd';
const blockId = 'block:01a2a73e-c872-7b08-b2d7-8c45f96639f7';
const input = { tool: 'codex', blockId, threadId: 'thread-1' };
const fixture = (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'rws-rex-')));
  const original = {
    PATH: process.env.PATH,
    RWS_REX: process.env.RWS_REX,
    RWS_HOME: process.env.RWS_HOME,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(folder, { recursive: true, force: true });
  });
  process.env.PATH = folder + ':' + process.env.PATH;
  writeFileSync(join(folder, 'codex'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  process.env.RWS_HOME = folder;
  process.env.RWS_REX = join(folder, 'rex');
  writeFileSync(
    process.env.RWS_REX,
    `#!${process.execPath}
import {readFileSync,appendFileSync} from 'node:fs'
const home=process.env.RWS_HOME;
const state=JSON.parse(readFileSync(home+'/state','utf8'));
const [flag,cmd,verb,...args]=process.argv.slice(2);
if (flag!=='--autostart=false' || state.offline) process.exit(1);
const stdin=args.at(-1)==='-'?JSON.parse(readFileSync(0,'utf8')):null;
appendFileSync(home+'/log', JSON.stringify({cmd,verb,args,stdin})+'\\n');
const session_id='${sessionId}',block_id='${blockId}';
const out=o=>{ console.log(JSON.stringify(o)); process.exit() };
if(cmd==='server') out({instance_id:state.instance||'instance',host_id:'host',rex_version:'1.0.1',you:{transport:'unix'}})
if(cmd==='ls') out({sessions:state.gone?[]:[{session_id}]})
if(cmd==='new') out({session_id})
if(cmd==='run') out({block_ids:[block_id]})
if(cmd==='block'&&verb==='types') out({creators:state.preview?[{flavors:[{flavor:'com.superlogical.fs.browser'},{flavor:'com.superlogical.viewer.file'}]}]:[]})
if(cmd==='block'&&verb==='new') out({block_ids:[block_id]})
if(cmd==='block'&&verb==='inspect') out({session_id:state.moved?'session:01a2a73e-c871-761e-b542-e485f997a7df':session_id,block:{block_id,creator_name:'com.superlogical.terminal',host_id:'host'}})
if (cmd!=='block'||verb!=='call'||args[1]!==session_id||args[3]!==block_id) process.exit(2)
switch(args[4]){
  case 'process': out({last_exit:state.exit??null,foreground:{pid:state.pid||17,name:state.name||'codex',cwd:state.cwd}})
  case 'program_status': out({records:[{state:state.busy?'working':'idle',owner:{pid:state.owner||17,name:'codex'}}]})
  case 'modes': out({modes:[{name:'bracketed_paste',set:!state.plain}]})
  case 'format': out({content:'Screen',eof:true})
  case 'write': out({bytes_written:Buffer.byteLength(stdin.data)})
}
process.exit(3)`,
    { mode: 0o700 },
  );
  const set = (state) => writeFileSync(join(folder, 'state'), JSON.stringify(state));
  set({});
  return {
    ws: { id: 'w1', name: 'A window', folder, sessionId },
    set,
    log: () =>
      readFileSync(join(folder, 'log'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l)),
  };
};

test('same project across folders and pane reuse without inheriting old delivery targets', (t) => {
  const { ws, set, log } = fixture(t);
  const { id } = create({ folder: ws.folder });
  const design = join(ws.folder, 'Design space');
  mkdirSync(design);
  const call = (action, data = {}) => dispatch({ action, id, data });
  call('folder.attach', { path: design });
  call('rex.launch', { tool: 'codex', folder: design });
  const args = log().find((e) => e.cmd === 'run').args;
  assert.equal(args[args.indexOf('--cwd') + 1], design);
  assert.ok(args.includes('RWS_WORKSPACE=' + id));
  set({ cwd: design });
  const first = registerAgent({ ...input, workspace: id }).agents[0];
  registerAgent({ ...input, workspace: id, threadId: 'thread-2' });
  registerAgent({ ...input, workspace: id, threadId: 'thread-2' });
  const project = call('project');
  assert.equal(project.folder, ws.folder);
  assert.equal(project.agents.length, 1);
  assert.equal(project.agents[0].threadId, 'thread-2');
  assert.equal(project.conversations.length, 2);
  assert.equal(project.conversations[0].folder, design);
  assert.equal(call('search', { query: 'thread-1' })[0].kind, 'conversation');
  assert.throws(() => call('agent.draft', { id: first.id, text: 'stale' }), /Unknown agent/);
  assert.ok(!log().some((o) => o.args.includes('write')));
});

test('agent lookup skips relative PATH entries, directories and non-executable files', (t) => {
  const { ws } = fixture(t);
  const path = join(ws.folder, 'codex');
  process.env.PATH = '.:relative:' + ws.folder;
  assert.equal(agentExecutable('codex'), path);
  assert.throws(() => agentExecutable('../codex'));
  rmSync(path);
  writeFileSync(path, 'not executable', { mode: 0o600 });
  assert.notEqual(agentExecutable('codex'), path);
  rmSync(path);
  mkdirSync(path);
  assert.notEqual(agentExecutable('codex'), path);
});

test('session creation, exact reuse, explicit launch with no daemon and correct workspace', (t) => {
  const { ws, set, log } = fixture(t);
  assert.equal(status().version, '1.0.1');
  assert.ok(open({ ...ws, sessionId: null }).created);
  assert.ok(!open(ws).created);
  assert.equal(sessionForBlock(blockId), sessionId);
  assert.equal(launch(ws, 'codex').blockId, blockId);
  assert.throws(() => launch(ws, 'sh'));
  assert.throws(() => open({ ...ws, archived: true }));
  assert.throws(() => open({ ...ws, hostId: 'another' }));
  const launched = log().find((o) => o.cmd === 'run');
  assert.ok(launched.args.includes('RWS_WORKSPACE=w1'));
  assert.deepEqual(launched.args.slice(-3), ['--', join(ws.folder, 'codex'), '--no-daemon']);
  launchView(ws, 'panel');
  assert.deepEqual(log().at(-1).args.slice(-2), ['panel', 'w1']);
  set({ exit: 127 });
  assert.throws(() => launch(ws, 'claude'), /exited/);
  set({ gone: true });
  assert.throws(() => launch(ws, 'codex'), /disappeared/);
  set({ offline: true });
  assert.equal(status().ok, false);
  assert.throws(() => open(ws));
  assert.equal(log().filter((o) => o.cmd === 'new').length, 1);
});

test('draft is a single bracketed paste over stdin, no Enter or terminal controls', (t) => {
  const { ws, log } = fixture(t);
  const agent = register(ws, input);
  assert.equal(capture(agent), 'Screen');
  const receipt = deliver(agent, 'Review\nline 2 😄');
  assert.equal(receipt.submitted, false);
  assert.equal(receipt.drafted, true);
  assert.equal(log().at(-1).stdin.data, '\x1b[200~Review ↵ line 2 😄\x1b[201~');
  assert.throws(() => deliver(agent, '\x1b[201~\r'), /Invalid/);
  assert.throws(() => deliver(agent, '\x03'), /Invalid/);
});

test('identity changes and non-idle targets fail closed without writing', (t) => {
  const { ws, set, log } = fixture(t);
  const a = register(ws, input);
  for (const patch of [
    { busy: true },
    { owner: 18 },
    { name: 'zsh' },
    { pid: 22 },
    { instance: 'restarted' },
    { plain: true },
    { moved: true },
  ]) {
    set(patch);
    assert.throws(() => deliver(a, 'message'));
  }
  set({});
  register(ws, { ...input, threadId: 'another' });
  assert.throws(() => deliver(a, 'stale'), /registration changed/);
  assert.throws(() => capture(a), /registration changed/);
  assert.throws(() => register(ws, { ...input, blockId: 'focused' }), /full Rex/);
  assert.throws(() => register(ws, { ...input, threadId: '../bad' }));
  assert.equal(
    log().some((o) => o.args.includes('write')),
    false,
  );
});

test('optional SessionStart hooks ignore subagents and unrelated sessions', async () => {
  const received = [];
  const event = { hook_event_name: 'SessionStart', session_id: input.threadId };
  const env = { REX_BLOCK: blockId, RWS_WORKSPACE: 'w1' };
  const run = (tool, payload, settings = env) =>
    onStart(tool, settings, Readable.from([JSON.stringify(payload)]), (r) => received.push(r));
  await run('codex', event, {});
  await run('codex', { ...event, agent_id: 'child' });
  await run('codex', { ...event, hook_event_name: 'Stop' });
  await run('codex', event);
  await run('claude', event);
  assert.deepEqual(received, [
    { ...input, workspace: 'w1' },
    { ...input, tool: 'claude', workspace: 'w1' },
  ]);
});

test('file actions probe the preview API and resolve project files before opening them', (t) => {
  const { ws, set, log } = fixture(t);
  assert.throws(() => openFileBlock(ws), /preview/);
  set({ preview: true });
  assert.equal(openFileBlock(ws).flavor, 'com.superlogical.fs.browser');
  assert.deepEqual(log().at(-1).stdin, { working_dir: ws.folder });
  assert.equal(openFileBlock(ws, 'state').flavor, 'com.superlogical.viewer.file');
  assert.deepEqual(log().at(-1).stdin, { path: join(ws.folder, 'state') });
  assert.throws(() => openFileBlock(ws, process.execPath), /within/);
});
