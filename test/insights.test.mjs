import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { dispatch } from '../core/actions.mjs';
import { brief } from '../core/brief.mjs';
import { onStart } from '../integrations/session-start.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rws-insights-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, 'project');
  mkdirSync(folder);
  t.mock.property(process, 'env', { ...process.env, RWS_HOME: join(dir, 'store'), RWS_EMBEDDINGS: 'off' });
  const { id } = dispatch({ action: 'create', data: { name: 'Research', folder } });
  const call = (action, data) => dispatch({ action, id, data });
  function add(name, text, fields = {}) {
    const path = join(folder, name);
    writeFileSync(path, text);
    return call('source.track', { path, ...fields });
  }
  return { call, add, dir };
}

const prose = 'Count activation after a customer completes the first purchase within seven days of signup.';
test('a duplicate resolution checks both versions, preserves originals and remembers intentional reuse', (t) => {
  const { add, call } = fixture(t);
  const a = add('metric.md', prose);
  const b = add('rule.md', 'Track activation by counting users who buy within a week of registering.');
  const match = () => call('insights').duplicates[0];
  const old = match();
  assert.match(old.reason, /activation/);
  writeFileSync(a.path, prose + ' Exclude refunds.');
  assert.throws(() => call('duplicate.resolve', { id: old.id, choice: 'keep', keep: a.id }), /changed/);
  call('duplicate.resolve', { id: match().id, choice: 'dismiss' });
  assert.equal(match(), undefined);
  writeFileSync(a.path, prose);
  assert.throws(() => call('duplicate.resolve', { id: match().id, choice: 'keep', keep: 'other' }), /Choose/);
  call('duplicate.resolve', { id: match().id, choice: 'related' });
  assert.equal(match(), undefined);
  const [left, right] = call('project').sources;
  assert.equal(left.related[0].id, b.id);
  assert.equal(right.related[0].id, a.id);
  assert.equal(readFileSync(a.path, 'utf8'), prose);
});

test('ten visible matches do not hide the next pair after review', (t) => {
  const { add, call } = fixture(t);
  for (let i = 0; i < 6; i++) add(i + '.txt', prose);
  const before = call('insights').duplicates;
  assert.equal(before.length, 10);
  call('duplicate.resolve', { id: before[0].id, choice: 'dismiss' });
  assert.equal(call('insights').duplicates.length, 10);
});

test('unavailable, redirected, oversize, binary and web sources stay out of reasoning', (t) => {
  const { add, call, dir } = fixture(t);
  const body = 'Decision: Publish a confidential survey.';
  const moved = add('moved.txt', body);
  rmSync(moved.path);
  writeFileSync(join(dir, 'private.txt'), body);
  symlinkSync(join(dir, 'private.txt'), moved.path);
  add('large.txt', body + '\n' + 'x'.repeat(131072));
  add('raw.md', body + '\n\0');
  add('file.docx', body);
  add('bad.md', Buffer.from([0xfe, 0xff]));
  call('source.track', { path: 'https://example.invalid/never-read' });
  const draft = add('presented.md', body);
  call('source.delivery', { id: draft.id, delivered: true });
  const parked = add('old.md', body);
  call('source.park', { id: parked.id, parked: true });
  const result = call('insights');
  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(result.skipped.map((s) => s.reason), [
    'Unavailable', 'Over 128 KiB', 'Binary file', 'Unsupported format', 'Unavailable or invalid UTF-8', 'Link only',
  ]);
  assert.doesNotMatch(call('brief').text, /confidential|never-read|old.md|presented.md/);
});

test('scope, explicit supersession and changed evidence carry into the next session', (t) => {
  const { add, call } = fixture(t);
  call('note.set', { text: 'Research the pilot.\nDecision: Allow pilot teams to export reports.' });
  const accept = (item, options) => call('decision.resolve', { id: item.id, choice: 'accept', ...options });
  const suggestion = () => call('insights').suggestions[0];
  const original = accept(suggestion(), { scope: 'EU' });
  const next = add('meeting.md', 'Private survey notes\nDecision: Do not allow pilot teams to export reports.',
    { scope: 'EU' });
  const proposed = suggestion();
  assert.deepEqual(proposed.possibleConflictIds, [original.id]);
  assert.match(call('brief').text, /Possible conflict/);
  assert.throws(() => accept(proposed), /conflicting/);
  const decision = accept(proposed, { replaces: original.id });
  assert.equal(decision.line, 2);
  assert.equal(call('project').currentDecisions.length, 1);
  assert.equal(call('get').decisions.length, 2);
  const { text } = call('brief');
  assert.match(text, /Do not allow pilot/);
  assert.match(text, /Research the pilot/);
  assert.doesNotMatch(text, /Private survey notes|Allow pilot teams/);
  assert.equal(call('get').currentDecisions[0].citationChanged, false);
  writeFileSync(next.path, 'Reopened the question.');
  assert.equal(call('project').currentDecisions[0].citationChanged, true);
  assert.match(call('brief').text, /Citation changed or unavailable/);
});

test('focused briefs find relevant evidence without echoing file bodies and fit the byte budget', (t) => {
  const { call, add } = fixture(t);
  add('budget.md', 'Recruitment cost');
  add('research.md', 'Interview agenda for acquisition. Private interview answers.');
  const result = call('brief', { query: 'acquisition' }).text;
  assert.ok(result.indexOf('research.md') < result.indexOf('budget.md'));
  assert.doesNotMatch(result, /Private interview|acquisition/);
  const ws = call('get');
  ws.decisions = Array.from({ length: 100 }, (_, i) => ({ id: String(i), text: '🎯'.repeat(200) }));
  const packed = brief(ws);
  assert.ok(Buffer.byteLength(packed.text) <= 6000);
  assert.ok(packed.omitted > 0);
});

test('provider startup needs explicit opt-in and a matching live registration', async () => {
  for (const tool of ['claude', 'codex']) {
    const env = { REX_BLOCK: 'b', RWS_WORKSPACE: 'w' };
    const agent = { blockId: 'b', tool, threadId: 't', sessionId: 's' };
    const event = JSON.stringify({ hook_event_name: 'SessionStart', session_id: 't' });
    const ws = { id: 'w', name: 'Test', autoContext: true, sessionId: 's', agents: [agent] };
    const run = (override) => onStart(tool, env, Readable.from([event]), () => ({ ...ws, ...override }));
    for (const other of [{ autoContext: false }, { autoContext: 'on' }, { archived: true }, { id: 'wrong' },
      { sessionId: 'wrong' }, { agents: [] }, { agents: [{ ...agent, threadId: 'other' }] }])
      assert.equal(await run(other), undefined);
    assert.deepEqual(await run({}), { hookSpecificOutput: {
      hookEventName: 'SessionStart', additionalContext: brief(ws).text,
    } });
  }
});

test('a new session can reuse the working deck and trace a changed definition across folders', (t) => {
  const { call, add, dir } = fixture(t);
  const data = join(dir, 'analysis');
  mkdirSync(data);
  call('folder.attach', { path: data });
  const metric = join(data, 'definition.md');
  writeFileSync(metric, prose);
  const definition = call('source.track', { path: metric });
  const prd = add('requirements.md', 'Eligibility for the pilot requires an existing subscription.', { kind: 'PRD' });
  const slides = 'Activation and pilot eligibility. Exclude internal users.';
  const live = add('leadership.md', slides, { from: prd.id, relation: 'derived', kind: 'Deck' });
  const sent = add('presented.md', slides, { from: prd.id, relation: 'derived', kind: 'Deck' });
  for (const item of [live, sent])
    call('source.input', { id: item.id, from: definition.id, section: 'Slide 3' });
  call('source.delivery', { id: sent.id, delivered: true });
  add('interviews.md', 'Ask about churn in interviews. Prepare the research agenda.');
  add('meeting.md', 'Decision: Limit pilot enrollment to 50 teams.', { scope: 'Canada' });
  const old = call('decision.resolve', { id: call('insights').suggestions[0].id, choice: 'accept' });
  add('followup.md', 'Decision: Limit pilot enrollment to 25 teams.', { scope: 'Canada' });
  const [next] = call('insights').suggestions;
  assert.deepEqual(next.possibleConflictIds, [old.id]);
  call('decision.resolve', { id: next.id, choice: 'accept', replaces: old.id });
  writeFileSync(metric, prose.replace('seven', 'fourteen'));
  const deck = call('brief', { query: 'leadership deck' }).text;
  assert.match(deck, /leadership.md.*checkInputs.*Slide 3/);
  assert.doesNotMatch(deck, /presented.md|50 teams/);
  const agenda = call('brief', { query: 'research agenda' }).text;
  assert.ok(agenda.indexOf('interviews.md') < agenda.indexOf('leadership.md'));
  for (const focus of [deck, agenda]) assert.match(focus, /Canada.*25 teams.*line/);
  call('folder.detach', { path: data });
  assert.match(call('brief').text, /definition.md.*missing/);
  assert.equal(readFileSync(sent.path, 'utf8'), slides);
  assert.ok(call('project').insights.duplicates.every(
    (pair) => ![pair.left, pair.right].some((id) => id === live.id || id === sent.id)));
});
