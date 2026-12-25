import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch } from '../core/actions.mjs';

function fixture(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(),'rws-organize-')));
  t.after(() => rmSync(base,{recursive:true,force:true}));
  const folder = join(base,'project');
  mkdirSync(folder);
  t.mock.property(process,'env',{...process.env,RWS_HOME:join(base,'store'),CODEX_HOME:base,RWS_EMBEDDINGS:'off'});
  const { id } = dispatch({action:'create',data:{name:'Orchard',folder}});
  const call = (action,data={}) => dispatch({action,id,data});
  const write = (name,body) => writeFileSync(join(folder,name),body);
  return {folder,base,call,write};
}

test('folder intake is scoped, incremental and revocable, retaining references', t => {
  const {folder,base,write,call} = fixture(t);
  for (const dir of ['.git','vendor','private','build','node_modules','Research']) {
    mkdirSync(join(folder,dir));
    write(dir+'/interview.md','# Interview');
  }
  write('credentials.csv','hidden');
  write('pilot.csv','measure,value');
  symlinkSync(join(folder,'pilot.csv'),join(folder,'alias.md'));
  assert.equal(call('index').sources.length,0);
  assert.throws(() => call('organize.set',{enabled:true,folder:base}));
  const stats = call('organize.set',{enabled:true});
  assert.equal(stats.newCount,2);
  assert.equal(stats.indexedCount,2);
  const ws = call('project');
  assert.equal(ws.organization.indexedCount,0);
  assert.deepEqual(ws.sources.map(x=>x.category).sort(),['Data','Research']);
  assert.equal(ws.sources.find(x=>x.category==='Research').topic,'Research');
  assert.equal(ws.autoContext,false);
  assert.deepEqual(ws.recallFolders ?? [],[]);
  call('organize.set',{enabled:false});
  write('new.md','# Should stay untracked');
  assert.equal(call('index').sources.length,2);
  const other = join(base,'other');
  mkdirSync(other);
  call('folder.attach',{path:other});
  call('recall.set',{enabled:true,folder:other});
  call('organize.set',{enabled:true,folder:other});
  call('folder.detach',{path:other});
  assert.deepEqual(call('organize.status').folders,[]);
  assert.deepEqual(call('organize.status').recallFolders,[]);
});

test('a late decision after 100 files appears once, stays tentative and follows edits', t => {
  const {call,write} = fixture(t);
  for (let i=0;i<100;i++) write(i+'.md','Other material '+i);
  call('organize.set',{enabled:true});
  write('call.md','# Meeting\nTopic: Web\nDecision: Admit seventeen teams to the Portuguese pilot.');
  const ws = call('project');
  assert.equal(ws.organization.indexedCount,1);
  assert.equal(ws.insights.similarityOmitted,41);
  assert.equal(ws.currentDecisions.length,0);
  const source = ws.sources.find(x=>x.title==='call.md');
  assert.equal(source.topic,'Web');
  assert.equal(ws.insights.suggestions[0].sourceId,source.id);
  assert.equal(ws.insights.suggestions[0].line,3);
  const startup = call('brief').text;
  assert.match(startup,/call.md/);
  assert.doesNotMatch(startup,/seventeen/);
  write('call.md','# Meeting\nReopened for review.');
  const changed = call('project');
  assert.equal(changed.organization.changedCount,1);
  assert.equal(changed.insights.suggestions.length,0);
});

test('reference checks follow edits without inferring a link to an ambiguous name', t => {
  const {call,write,folder} = fixture(t);
  for (const dir of ['a','b']) {
    mkdirSync(join(folder,dir));
    write(dir+'/spec.md','# Requirements\nVersion one.');
  }
  write('deck.md','# Slides\nSee spec.md');
  write('slides.md','# Presentation\nSee [web](a/spec.md#pilot)');
  call('organize.set',{enabled:true});
  const find = title => call('index').sources.find(x=>x.title===title);
  assert.deepEqual(find('deck.md').references,[]);
  const before = find('slides.md');
  assert.equal(before.references.length,1);
  assert.equal(before.affected,false);
  write('a/spec.md','# Requirements\nVersion two.');
  const after = find('slides.md');
  assert.equal(after.reviewInputs[0].id,before.references[0].id);
  assert.throws(() => call('source.ack',{id:before.id,version:before.version}),/changed/);
  call('source.ack',{id:after.id,version:after.version});
  assert.equal(find('slides.md').affected,false);
});

test('repeated meeting templates cannot crowd out related requirements', t => {
  const {call,write} = fixture(t);
  const base = 'Participants reviewed search capacity, request volume, support availability, active service regions, ticket counts and delayed operations.';
  for (let i=0;i<25;i++) write('meeting-'+i+'.md',base+' Round '+i);
  const shared = 'Invite only web teams. Save the selected filters and display the original date range. Preserve the original permission of each group.';
  write('first.md','# PRD\n'+shared+' Draft one.');
  write('second.md','# Requirements\n'+shared+' Revised for the executive steering committee.');
  call('organize.set',{enabled:true});
  const {sources,insights} = call('project');
  const ids = sources.filter(x=>x.category==='Requirements').map(x=>x.id);
  assert.ok(insights.duplicates.some(d=>ids.includes(d.left)&&ids.includes(d.right)));
});
