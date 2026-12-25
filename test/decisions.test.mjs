import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentDecisions, decisionSuggestions, resolveDecision } from '../core/decisions.mjs';

const doc = (text, overrides = {}) => ({
  id: 'meeting', version: 'v1', title: 'Planning', scope: 'Pilot', text, ...overrides,
});

test('extracts explicit claims with line references and skips speculation, quotes and examples', () => {
  const body = [
    '# Planning meeting',
    '- **Decision:** Include invited users only.',
    'We agreed to postpone the trial.',
    'The team decided not to remove the export limit.',
    '## Decisions',
    '- Enable the guided tour.',
    '## Open questions',
    '- Review the design.',
    'Decision: Has the trial been approved?',
    'Proposed decision: Invite all users.',
    'Decision: pending review.',
    'We did not decide to run a test.',
    'Decision: No decision was made.',
    '> Decision: Keep old scope.',
    '~~~',
    'Decision: This is a sample.',
    '~~~',
    'Agreed: Include invited users only',
    'Decision-making tips',
    '## Decisions',
    '- We didn’t agree to add a trial.',
    '- No consensus on the plan.',
  ].join('\r\n');
  const result = decisionSuggestions({}, [doc(body)]);
  assert.deepEqual(result.map(({ text, line }) => [text, line]), [
    ['Include invited users only.', 2],
    ['postpone the trial.', 3],
    ['not to remove the export limit.', 4],
    ['Enable the guided tour.', 6],
  ]);
  assert.equal(result[0].sourceId, 'meeting');
  assert.equal(result[0].scope, 'Pilot');
  assert.equal(result[0].sourceVersion, 'v1');
});

test('duplicate suggestions do not multiply across sources or return after dismissal', () => {
  const ws = {};
  const a = doc('Decision: Keep a 30 day trial.');
  const b = doc('Agreed: Keep a 30 day trial', { id: 'other' });
  const all = decisionSuggestions(ws, [a, b]);
  assert.equal(all.length, 1);
  const id = all[0].id;
  assert.deepEqual(resolveDecision(ws, [a], { id, choice: 'dismiss' }), { id, dismissed: true });
  assert.deepEqual(decisionSuggestions(ws, [{ ...a, version: 'v2' }, b]), []);
  assert.equal(decisionSuggestions(ws, [{ ...b, scope: 'All' }]).length, 1);
  assert.equal(decisionSuggestions(ws, [doc('Decision: Keep a 60 day trial.')]).length, 1);
  assert.equal(ws.decisions, undefined);
});

test('a scoped disagreement requires an explicit choice and retains the previous evidence', () => {
  const ws = { decisions: [
    { id: 'old', text: 'Allow invited teams to export reports.', sourceId: 'original' },
    { id: 'other', text: 'Allow invited teams to export reports.', scope: 'EU' },
    { id: 'unrelated', text: 'Retain all sample data.' },
  ] };
  const docs = [doc('Decision: Do not allow invited teams to export reports.')];
  const [{ id, possibleConflictIds }] = decisionSuggestions(ws, docs);
  assert.deepEqual(possibleConflictIds, ['old']);
  const accept = { id, choice: 'accept' };
  assert.throws(() => resolveDecision(ws, docs, accept), /conflicting/);
  assert.throws(() => resolveDecision(ws, docs, { ...accept, replaces: 'unrelated' }), /conflicting/);
  assert.throws(() => resolveDecision(ws, docs, { ...accept, replaces: 'unknown' }), /current/);
  assert.equal(ws.decisions.length, 3);
  const kept = structuredClone(ws);
  resolveDecision(kept, docs, { ...accept, replaces: 'keep' });
  assert.equal(currentDecisions(kept).length, 4);
  const d = resolveDecision(ws, docs, { ...accept, replaces: 'old', text: 'forged' });
  assert.equal(d.replaces, 'old');
  assert.equal(d.text, 'Do not allow invited teams to export reports.');
  assert.equal(d.line, 1);
  assert.equal(d.sourceVersion, 'v1');
  assert.equal(ws.decisions[0].supersededBy, d.id);
  assert.equal(ws.decisions[0].sourceId, 'original');
  assert.deepEqual(currentDecisions(ws).map((x) => x.id), ['other', 'unrelated', d.id]);
  assert.deepEqual(decisionSuggestions(ws, docs), []);
  assert.throws(() => resolveDecision(ws, docs, accept), /changed/);
});

test('stale reviews, archived workspaces and invalid requests fail without mutations', () => {
  const ws = { decisions: [] };
  const docs = [doc('Decision: Limit trial to 50 members.')];
  const [{ id }] = decisionSuggestions(ws, docs);
  const accept = { id, choice: 'accept' };
  for (const edit of [{ version: 'new' }, { parked: true }, { status: 'superseded' },
    { text: '\n' + docs[0].text }, { scope: 'Full' }]) {
    assert.throws(() => resolveDecision(ws, [{ ...docs[0], ...edit }], accept), /changed/);
  }
  assert.throws(() => resolveDecision({ archived: true }, docs, accept), /Restore/);
  assert.throws(() => resolveDecision(ws, docs, { ...accept, choice: 'edit' }), /accept/);
  assert.throws(() => resolveDecision(ws, docs, { ...accept, scope: '\n' }), /scope/);
  assert.deepEqual(ws, { decisions: [] });
  const accepted = resolveDecision(ws, docs, { ...accept, scope: 'New customers' });
  assert.equal(accepted.scope, 'New customers');
  assert.deepEqual(decisionSuggestions(ws, docs), []);
});

test('imported decision titles and explicit replacements override chronological hints', () => {
  const ws = { decisions: [
    { id: 'D-001', text: 'Limit trial to 50 members.\n\nReplaced by D-002.\n\nWhy.', createdAt: 900 },
    { id: 'D-002', text: 'Limit trial to 100 members.\n\nReplaces D-001.', createdAt: 100 },
  ] };
  assert.deepEqual(currentDecisions(ws).map((x) => x.id), ['D-002']);
  assert.deepEqual(decisionSuggestions(ws, [doc('Decision: Limit trial to 50 members.', { scope: '' })]), []);
  const docs = [doc('Decision: Limit trial to 75 members.')];
  const [candidate] = decisionSuggestions(ws, docs);
  assert.deepEqual(candidate.possibleConflictIds, ['D-002']);
  assert.equal(decisionSuggestions(ws, [doc('Decision: Add 75 access keys.')])[0].possibleConflictIds.length, 0);
});

test('a reviewer cannot bypass a disagreement by changing the proposed scope', () => {
  const ws = { decisions: [{ id: 'eu', scope: 'EU', text: 'Allow invited teams to export reports.' }] };
  const docs = [doc('Decision: Do not allow invited teams to export reports.')];
  const [{ id, possibleConflictIds }] = decisionSuggestions(ws, docs);
  assert.deepEqual(possibleConflictIds, []);
  const input = { id, choice: 'accept', scope: 'EU' };
  assert.throws(() => resolveDecision(ws, docs, input), /conflicting/);
  resolveDecision(ws, docs, { ...input, replaces: 'eu' });
  assert.equal(currentDecisions(ws).length, 1);
});

test('caps output and skips unavailable evidence', () => {
  const body = Array.from({ length: 80 }, (_, i) => 'Decision: Use design ' + i).join('\n');
  assert.equal(decisionSuggestions({}, [doc(body)]).length, 30);
  assert.deepEqual(decisionSuggestions({}, [doc(''), doc(body, { parked: true })]), []);
});
