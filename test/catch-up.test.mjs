import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { dispatch } from '../core/actions.mjs';
import { applyCatchUp } from '../core/catch-up.mjs';

function handoff(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(),'rws-ops-')));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const folder = join(dir,'handoff');
  mkdirSync(folder);
  t.mock.property(process,'env',{ ...process.env, RWS_HOME:join(dir,'store'), CODEX_HOME:dir });
  const {id} = dispatch({action:'create',data:{folder,name:'Service desk'}});
  const call = (action,data={})=>dispatch({action,id,data});
  const path = join(folder,'handoff.md');
  writeFileSync(path,'# Shift handoff\nDecision: Route escalations to the on-call lead.\n');
  call('organize.set',{enabled:true});
  call('source.track',{path:'https://wiki.example.org/runbook?token=private',title:'Runbook',kind:'Shared original',scope:'Escalations'});
  call('note.set',{text:'Preserve the rota.'});
  call('task.add',{title:'Check overnight coverage',detail:'Ask the desk lead.'});
  call('decision.add',{text:'Route escalations to the desk.',scope:'Escalations'});
  return {id,path,call};
}

test('review a local shift handoff without duplicating a shared runbook or changing working records', t=>{
  const {id,path,call}=handoff(t);
  const view = call('catch-up');
  assert.equal(view.history.connected,false);
  assert.equal(view.history.excerpts.length,0);
  assert.ok(view.warnings.length);
  assert.equal(view.note,'Preserve the rota.');
  assert.equal(view.candidates.length,1);
  const remote = view.sources.find(s=>s.title==='Runbook');
  assert.equal(remote.kind,'Shared original');
  assert.equal(remote.unverifiedHost,'wiki.example.org');
  const brief = call('brief').text;
  assert.match(brief,/Shared original/);
  assert.match(brief,/Publish only when asked/);
  assert.doesNotMatch(brief,/wiki\.example|token=private/);
  assert.doesNotMatch(JSON.stringify(view),/token=private/);
  assert.equal(call('get').tasks[0].status,'todo');
  const changes = {
    revision:view.revision,
    note:view.note+' Waiting on coverage.',
    tasks:[{id:view.tasks[0].id,status:'waiting'},{title:'Draft the runbook change'}],
    decisions:[{candidate:view.candidates[0].id,scope:'Escalations',replaces:view.decisions[0].id}],
  };
  const result = applyCatchUp(id,changes);
  const after = call('catch-up');
  assert.equal(after.revision,result.revision);
  assert.equal(after.note,changes.note);
  assert.deepEqual(after.tasks.map(x=>x.status),['waiting','todo']);
  assert.equal(after.tasks[0].detail,'Ask the desk lead.');
  assert.equal(after.decisions.length,1);
  assert.equal(after.decisions[0].line,2);
  assert.equal(after.decisions[0].replaces,view.decisions[0].id);
  assert.equal(call('get').decisions.length,2);
  assert.equal(readFileSync(path,'utf8'),'# Shift handoff\nDecision: Route escalations to the on-call lead.\n');
  assert.throws(()=>applyCatchUp(id,changes),/Workspace changed/);
});

test('a concurrent edit, duplicate task, stale citation or unsupported action cannot partially update records', t=>{
  const {id,call,path}=handoff(t);
  const view=call('catch-up');
  const changes={revision:view.revision,note:'Ready',tasks:[{title:'Call the manager'}]};
  assert.throws(()=>applyCatchUp(id,{...changes,tasks:[...changes.tasks,{title:'  CHECK overnight   coverage'}]}),/already exists/);
  assert.throws(()=>applyCatchUp(id,{...changes,publish:true}),/Unexpected/);
  writeFileSync(path,'Unresolved');
  assert.throws(()=>applyCatchUp(id,{...changes,decisions:[{candidate:view.candidates[0].id}]}),/suggestion changed/);
  assert.equal(call('get').tasks.length,1);
  assert.equal(call('get').note,view.note);
  call('note.set',{text:'New handoff'});
  assert.throws(()=>applyCatchUp(id,changes),/Workspace changed/);
  assert.equal(call('get').note,'New handoff');
  call('archive',{archived:true});
  assert.throws(()=>applyCatchUp(id,changes),/Restore/);
});

test('CLI inspection and reviewed JSON save work without a provider or Rex server', t=>{
  const {id,call}=handoff(t);
  const run=(args,input)=>spawnSync(process.execPath,['bin/rws','catch-up',id,'--json',...args],{input,encoding:'utf8'});
  const initial=run([]);
  assert.equal(initial.status,0,initial.stderr);
  const {revision}=JSON.parse(initial.stdout);
  const save=run(['--apply'],JSON.stringify({revision,tasks:[{title:'Brief support'}],decisions:[{text:'Hold the rota pending review.'}]}));
  assert.equal(save.status,0,save.stderr);
  assert.equal(call('get').tasks.length,2);
  assert.equal(call('get').decisions.length,2);
  assert.equal(run(['--apply','--open'],'{}').status,1);
});

test('per-workspace engine configuration preserves separate models, fallbacks and one-shot overrides', async t=>{
  const {id,call}=handoff(t);
  const {catchUpSelection}=await import('../core/models.mjs');
  call('model.set',{role:'review',model:'gpt-6-luna'});
  const defaults=call('catch-up.config');
  assert.equal(defaults.tool,'codex');
  assert.equal(defaults.model,'gpt-6-luna');
  assert.equal(defaults.mode,'review');
  assert.deepEqual(Object.keys(defaults.engines),['codex','claude','pi','opencode']);
  const pi=call('catch-up.set',{tool:'pi',model:'test/example:low',mode:'brief'});
  assert.equal(pi.model,'test/example:low');
  assert.equal(pi.mode,'brief');
  assert.equal(call('catch-up.set',{tool:'claude'}).model,undefined);
  call('catch-up.set',{model:'sonnet'});
  assert.equal(call('catch-up.set',{tool:'pi'}).model,'test/example:low');
  assert.equal(call('catch-up.set',{tool:'opencode'}).model,undefined);
  assert.deepEqual(catchUpSelection(call('get'),{tool:'codex',mode:'review'}),
    {tool:'codex',mode:'review',role:'review',model:'gpt-6-luna'});
  assert.equal(call('catch-up.config').tool,'opencode');
  for (const bad of [{tool:'sh'},{tool:'../pi'},{tool:'__proto__'},{mode:'unchecked'},{model:'--auto'},{tool:'pi',model:'foo;curl'},{tool:'opencode',model:'lab/test'}])
    assert.throws(()=>call('catch-up.set',bad));
  assert.equal(call('catch-up.config').tool,'opencode');
  const run=args=>spawnSync(process.execPath,['bin/rws','catch-up',id,'config','--json',...args],{encoding:'utf8'});
  assert.equal(JSON.parse(run(['--tool','claude']).stdout).model,'sonnet');
  assert.equal(JSON.parse(run(['--clear']).stdout).model,undefined);
  assert.equal(JSON.parse(run(['--tool','codex']).stdout).model,'gpt-6-luna');
  assert.notEqual(run(['--clear','--model','mistake']).status,0);
  call('archive',{archived:true});
  assert.throws(()=>call('catch-up.set',{mode:'review'}),/Restore/);
});

test('a briefing has no save instructions and its environment refuses the reviewed-change command',t=>{
  const {id,call}=handoff(t);
  const {revision}=call('catch-up');
  const brief=call('catch-up',{briefOnly:true});
  assert.equal(brief.mode,'brief');
  assert.equal(brief.revision,undefined);
  assert.equal(brief.save,undefined);
  process.env.RWS_CATCH_UP_MODE='brief';
  assert.equal(call('catch-up').mode,'brief');
  assert.throws(()=>applyCatchUp(id,{revision,note:'Changed'}),/Brief-only/);
  assert.equal(call('get').note,'Preserve the rota.');
});

test('a missing review engine fails before starting a Rex session or falling back to another account', t=>{
  const {call,path}=handoff(t);
  const dir=join(path,'..');
  process.env.PATH=dir;
  process.env.HOME=dir;
  process.env.RWS_REX=join(dir,'missing-rex');
  const config=call('catch-up.config');
  const missing=Object.keys(config.engines).find(tool=>!config.engines[tool].installed);
  if (missing) {
    call('catch-up.set',{tool:missing});
    assert.throws(()=>call('rex.catch-up'),/CLI not found/);
  }
  assert.throws(()=>call('rex.catch-up',{tool:'../codex'}),/Choose codex/);
  assert.equal(call('get').sessionId,null);
  assert.equal(call('get').lastLaunch,undefined);
});
