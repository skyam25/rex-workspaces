import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findOverlaps } from '../core/similarity.mjs';

const text = 'Count activation after a customer completes the first purchase within seven days of signup.';
const unrelated = 'Wetland restoration protects migratory birds and improves river water quality.';
const pair = (a, b) => findOverlaps([{ id: 'a', text, ...a }, { id: 'b', text, ...b }]);
const direction = (x) => [x, Math.sqrt(1 - x * x)];

test('portable paraphrase matching explains its concepts without title or vector hints', () => {
  const [match] = pair(
    { title: 'Scorecard' },
    { title: 'Funnel', text: 'Track activation by counting users who buy within a week of registering.' },
  );
  assert.equal(match.left, 'a');
  assert.equal(match.right, 'b');
  assert.match(match.reason, /concepts/i);
  assert.match(match.reason, /activation/);
  assert.match(match.reason, /purchase/);
  assert.ok(match.score > 0 && match.score < 1);
  const [pilot] = pair(
    { text: 'Eligibility for the pilot requires an existing subscription and a verified business account.' },
    { text: 'Only current subscribers with a verified company account qualify for the beta.' },
  );
  assert.match(pilot.reason, /eligibility/);
  assert.match(pilot.reason, /pilot/);
});

test('wording survives formatting changes and local edits, with bounded evidence', () => {
  const [exact] = pair({}, { text: '# ' + text.toUpperCase().replace('FIRST', '**FIRST**') });
  assert.equal(exact.score, 1);
  assert.match(exact.reason, /100% phrase overlap/);
  const [near] = pair({}, { text: text.replace('first', 'second') + ' Exclude refunds.' });
  assert.match(near.reason, /wording/i);
  assert.ok(near.score < exact.score);
  assert.ok(near.reason.length < 250);
  assert.deepEqual(Object.keys(near).sort(), ['left', 'reason', 'right', 'score']);
  const short = { text: 'Archive dormant accounts.' };
  assert.equal(pair(short, short)[0].score, 1);
  const [qualified] = pair(short, { text: 'Archive dormant accounts pending investigation.' });
  assert.match(qualified.reason, /concepts/i);
  assert.doesNotMatch(qualified.reason, /wording/i);
  assert.ok(qualified.score < 1);
});

test('metadata, templates and a few generic shared words cannot establish a match', () => {
  const meta = { title: 'Member pilot eligibility', kind: 'PRD', scope: 'Canada', vector: [1, 0] };
  for (const body of [undefined, '', '   ', meta.title, 'PRD Member pilot eligibility Canada', 'TBD']) {
    assert.deepEqual(pair({ ...meta, text: body }, meta), []);
  }
  assert.deepEqual(pair(meta, { ...meta, text: unrelated, vector: null }), []);
  const template = 'Project overview. Summary, goals, owner, status and next steps. ';
  assert.deepEqual(pair({ text: template + text }, { text: template + unrelated }), []);
  assert.deepEqual(
    pair({ text: 'Customer refund policy for the pilot' }, { text: 'Customer support feedback from the pilot' }),
    [],
  );
});

test('a common meeting template or launch topic can mask different questions', () => {
  const intro = 'Quarterly business review. Goals, next steps, decisions. Follow up with the team about ';
  assert.deepEqual(
    pair(
      { text: intro + 'travel budgets.', vector: [1, 0] },
      { text: intro + 'server outages.', vector: direction(0.885) },
    ),
    [],
  );
  assert.deepEqual(
    pair(
      { text: 'Launch plan for new active customers in the mobile app.' },
      { text: 'Launch plan for new mobile app users attending UX interviews.' },
    ),
    [],
  );
});

test('direct links and deck reuse of requirements are excluded even for identical content', () => {
  for (const relation of ['related', 'derived', 'supersedes']) {
    assert.deepEqual(pair({ from: 'b', relation }, {}), []);
    assert.deepEqual(pair({}, { from: 'a', relation }), []);
  }
  assert.deepEqual(pair({}, { from: ['parent', 'a'] }), []);
  assert.deepEqual(pair({ kind: 'PRD' }, { kind: 'Deck' }), []);
  assert.deepEqual(pair({ title: 'Leadership slides.pptx' }, { title: 'Product requirements.md' }), []);
  assert.equal(pair({ kind: 'presentation' }, { kind: 'deck' }).length, 1);
  assert.equal(pair({ kind: 'PRD' }, { kind: 'PRD' }).length, 1);
});

test('local cosine can recover distant vocabulary, with a lower bar for shared concepts', () => {
  const a = { text: 'Simplify registration to improve conversion rates.', vector: [1, 0] };
  const b = { text: 'Fewer onboarding forms help visitors become paying members.' };
  assert.deepEqual(pair(a, { ...b, vector: direction(0.89) }), []);
  const [semantic] = pair(a, { ...b, vector: direction(0.94) });
  assert.equal(semantic.score, 0.94);
  assert.match(semantic.reason, /cosine 0.94/i);
  const supported = { text: 'Streamline registration forms for higher conversion.' };
  assert.deepEqual(pair(a, { ...supported, vector: direction(0.79) }), []);
  const [combined] = pair(a, { ...supported, vector: direction(0.82) });
  assert.match(combined.reason, /registration/);
  assert.match(combined.reason, /cosine 0.82/);
  assert.equal(combined.score, 0.82);
});

test('missing, incompatible or invalid vectors cannot hide text matches or create new ones', () => {
  for (const vector of [undefined, [], [1], [1, 0, 0], [NaN, 1], [0, 0], [Infinity, 1], ['1', 0]]) {
    assert.deepEqual(pair({ vector: [1, 0] }, { text: unrelated, vector }), []);
    assert.equal(pair({ vector: [1, 0] }, { vector })[0].score, 1);
  }
  assert.deepEqual(pair({ vector: [1, 0] }, { text: unrelated, vector: [-1, 0] }), []);
});

test('top matches are bounded, distinct, ranked and stable without changing inputs', () => {
  const docs = Array.from({ length: 60 }, (_, i) => Object.freeze({ id: 's' + i, text }));
  docs[0] = Object.freeze({ id: 's0', text: text.replace('customer', 'subscriber') });
  docs.push({ id: 'extra', get text() { throw Error('read past input limit'); } });
  Object.freeze(docs);
  const matches = findOverlaps(docs);
  assert.equal(matches.length, 10);
  assert.equal(matches[0].left, 's1');
  assert.equal(matches[0].right, 's2');
  assert.deepEqual(matches, findOverlaps(docs));
  assert.equal(new Set(matches.map((m) => [m.left, m.right].sort().join(':'))).size, matches.length);
  assert.deepEqual(pair({}, { id: 'a' }), []);
  assert.equal(findOverlaps([docs[1], docs[1], docs[2]]).length, 1);
  assert.deepEqual(findOverlaps([]), []);
});
