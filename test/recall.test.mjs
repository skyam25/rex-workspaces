import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { discover, recall } from '../core/recall.mjs';
import { conversations, readConversation, recordConversation } from '../core/conversations.mjs';
import { dispatch } from '../core/actions.mjs';

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(),'recall-test-')));
  t.mock.property(process, 'env', { ...process.env, CODEX_HOME: home,
    RWS_HOME: join(home,'workspace'), RWS_REX: join(home,'no-server') });
  const folder = join(home,'project');
  const other = join(home,'other');
  const nested = join(folder,'nested');
  const sessions = join(home,'sessions');
  for (const path of [folder,other,nested,sessions]) mkdirSync(path);
  const ws = { folder, folders:[other], agents:[] };
  const index = join(home,'state_5.sqlite');
  const db = new DatabaseSync(index);
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, cwd TEXT, rollout_path TEXT, archived INT, title TEXT, created_at INT, updated_at INT, source TEXT)');
  t.after(() => { db.close(); rmSync(home,{recursive:true,force:true}); });
  function seed(id, cwd, turns, opts={}) {
    const file=join(sessions,id+'.jsonl');
    const header={type:'session_meta',payload:{id,cwd,source:'cli',...opts.meta}};
    writeFileSync(file,[header,...turns].map((record)=>JSON.stringify(record)).join('\n')+'\n');
    db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?,?)').run(id,cwd,opts.path??file,
      opts.archived??0, 'Project plan',1,opts.at??10,opts.source??'cli');
    return file;
  }
  return {ws,folder,other,nested,seed,index,db,home};
}

function message(text, role='user', timestamp=1, fields={}) {
  return {type:'response_item', timestamp, payload:{
    type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}],...fields,
  }};
}

test('only exact opted-in folders enter local history and recalling a message preserves its anchor', (t)=>{
  const {ws,folder,other,nested,seed}=fixture(t);
  seed('thread-01',folder,[message('Decision: active trial is 32.')]);
  seed('thread-02',other,[message('Correction: active trial is 28.','assistant',12)],{at:12});
  seed('thread-03',nested,[message('Confidential unrelated text')]);
  assert.deepEqual(discover(ws),[]);
  assert.deepEqual(conversations(ws),[]);
  ws.recallFolders=[folder];
  assert.deepEqual(discover(ws),[]);
  assert.deepEqual(discover(ws),[]);
  const [row]=conversations(ws);
  assert.deepEqual(row,{source:'local',tool:'codex',threadId:'thread-01',folder,title:'Project plan',firstSeen:1000,lastSeen:10000});
  assert.equal(ws.agents.length,0);
  assert.ok(!JSON.stringify(ws).includes('active trial'));
  assert.equal(recall(ws,'trial').length,1);
  ws.recallFolders.push(other);
  discover(ws);
  const hits=recall(ws,'trial');
  assert.deepEqual(hits.map(h=>h.threadId),['thread-02','thread-01']);
  assert.equal(hits[0].turnId,readConversation(ws,'codex','thread-02',true)[0].turnId);
  assert.deepEqual(recall(ws,'unrelated'),[]);
  ws.folders=[];
  assert.throws(()=>readConversation(ws,'codex','thread-02'),/Unknown/);
  ws.recallFolders=[];
  assert.deepEqual(recall(ws),[]);
  discover(ws);
  assert.deepEqual(ws.conversations,[]);
});

test('subagents, moved files, tool records, hidden messages and environment scaffolding stay private', (t)=>{
  const {ws,folder,other,seed,home}=fixture(t);
  ws.recallFolders=[folder];
  const file=seed('thread-01',folder,[
    message('# AGENTS.md instructions\nDo not include this'),
    message('<environment_context>hidden</environment_context>'),
    message('hidden','assistant',2,{phase:'commentary'}),
    message('hidden','assistant',3,{hidden:true}),
    message('hidden','developer'),
    message('hidden','user',4,{isSidechain:true}),
    message('hidden','assistant',5,{type:'function_call_output'}),
    message('Keep this decision.','user',6),
  ]);
  seed('thread-02',folder,[],{meta:{source:{subagent:{thread_spawn:{}}}}});
  seed('thread-03',folder,[],{meta:{cwd:other}});
  seed('thread-04',folder,[],{archived:1});
  seed('thread-05',folder,[],{path:join(home,'outside.jsonl')});
  seed('thread-06',folder,[],{source:'subagent'});
  const linked=seed('thread-07',folder,[]);
  rmSync(linked);
  symlinkSync(file,linked);
  assert.ok(discover(ws).length);
  assert.deepEqual(conversations(ws).map(r=>r.threadId),['thread-01']);
  assert.deepEqual(readConversation(ws,'codex','thread-01').map(r=>r.text),['Keep this decision.']);
  assert.deepEqual(recall(ws,'hidden'),[]);
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{cwd:other,id:'thread-01'}}));
  assert.throws(()=>readConversation(ws,'codex','thread-01'),/Unverified/);
  assert.deepEqual(recall(ws),[]);
});

test('Rex registration supersedes a discovery and survives disablement', (t)=>{
  const {ws,folder,seed}=fixture(t);
  ws.recallFolders=[folder];
  seed('thread-01',folder,[message('Decision: keep invite-only')]);
  discover(ws);
  recordConversation(ws,{tool:'codex',threadId:'thread-01',folder,registeredAt:20000});
  discover(ws);
  assert.equal(ws.conversations[0].source,'rex');
  assert.equal(ws.conversations.length,1);
  ws.recallFolders=[];
  discover(ws);
  assert.equal(ws.conversations[0].source,'rex');
  assert.deepEqual(recall(ws),[]);
});

test('bounded recall prioritizes decisions, limits excerpts and warns when a folder has many logs', (t)=>{
  const {ws,folder,seed}=fixture(t);
  ws.recallFolders=[folder];
  for (let i=1;i<=42;i++) seed('thread-'+String(i).padStart(3,'0'),folder,[
    message('Planning '+i,'user',i),
    message('Decision: '+i+' '+'x'.repeat(500),'assistant',i),
  ],{at:i});
  assert.ok(discover(ws).some(s=>s.includes('40')));
  assert.equal(ws.conversations.length,40);
  const hits=recall(ws);
  assert.equal(hits.length,8);
  assert.equal(hits[0].threadId,'thread-042');
  assert.ok(hits.every(h=>h.text.length<=482 && h.role==='assistant'));
});

test('a new workspace can find earlier chats on demand without sharing their text at startup', (t)=>{
  const {folder,seed}=fixture(t);
  seed('thread-01',folder,[message('Decision: new target is 17 invited teams.')]);
  const {id}=dispatch({action:'create',data:{folder}});
  const call=(action,data={})=>dispatch({action,id,data});
  assert.deepEqual(call('recall'),[]);
  call('recall.set',{enabled:true});
  assert.equal(call('recall',{query:'invited'})[0].text,'Decision: new target is 17 invited teams.');
  assert.equal(call('conversation.list')[0].title,'Project plan');
  assert.match(call('brief').text,/rws recall \. --json/);
  assert.doesNotMatch(call('brief').text,/new target|Project plan/);
  call('recall.set',{enabled:false});
  assert.doesNotMatch(call('brief').text,/rws recall/);
  assert.deepEqual(call('conversation.list'),[]);
  assert.deepEqual(call('recall'),[]);
  assert.throws(()=>call('conversation.read',{tool:'codex',threadId:'thread-01'}),/Unknown/);
});

test('general pickup shows user changes in sequence before assistant interpretations', t => {
  const {ws,folder,seed}=fixture(t);
  const first='A project update from yesterday with some background before the confirmed outcome. Decision: use 24 teams.';
  seed('thread-10',folder,[message(first,'user',10)],{at:10});
  seed('thread-11',folder,[message('Decision: reduce to 19. A proposal to expand remains open.','user',20),
    message('The approved plan uses 19.','assistant',21)],{at:21});
  ws.recallFolders=[folder];
  discover(ws);
  const hits=recall(ws);
  assert.deepEqual(hits.map(h=>[h.threadId,h.role]),
    [['thread-10','user'],['thread-11','user'],['thread-11','assistant']]);
  assert.equal(hits[0].text,first);
});

test('catch-up retrieves only connected evidence and skips earlier review instructions', async t => {
  const {catchUpPrompt}=await import('../core/catch-up-prompt.mjs');
  const {folder,other,seed}=fixture(t);
  seed('thread-01',folder,[message('Decision: Switch to split shifts.'),message(catchUpPrompt)]);
  seed('thread-02',other,[message('Unrelated contractor decision')]);
  const {id}=dispatch({action:'create',data:{folder}});
  const call=(action,data={})=>dispatch({action,id,data});
  assert.deepEqual(call('catch-up').history.excerpts,[]);
  call('recall.set',{enabled:true});
  assert.deepEqual(call('catch-up').history.excerpts.map(e=>e.text),['Decision: Switch to split shifts.']);
  assert.equal(call('get').decisions.length,0);
  seed('thread-03',folder,[message('Decision: Escalate to the weekend supervisor.')]);
  const view=call('catch-up',{focus:'weekend'});
  assert.equal(view.focus,'weekend');
  assert.equal(view.history.representedThreads,1);
  assert.equal(view.history.connectedThreads,2);
  assert.match(view.warnings.join(' '),/1 of 2/);
  assert.deepEqual(view.history.excerpts.map(e=>e.threadId),['thread-03']);
  assert.throws(()=>call('catch-up',{focus:'bad\ntopic'}),/short topic/);
  process.env.RWS_CATCH_UP_FOCUS='shifts';
  process.env.CODEX_THREAD_ID='thread-01';
  assert.deepEqual(call('catch-up').history.excerpts,[]);
});
