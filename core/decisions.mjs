import { createHash, randomBytes } from 'node:crypto';

const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const normalize = (s = '') => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const key = (s) => normalize(s).replace(/[.!]+$/, '');

// HWS imports keep the original Markdown body, including any replacement marker.
export function currentDecisions(ws) {
  return (ws.decisions ?? []).filter((d) =>
    !d.supersededBy && !d.replacedBy &&
    !(/^D-\d+$/.test(d.id) && /^Replaced by D-\d+\.$/m.test(d.text)),
  );
}

const label = /^(?:final decision|decision|decided|agreed|approved|resolved)(?:\s*[:–—]|\s+-)\s*/i;
const declaration = /^(?:(?:we|the team|team) (?:have |has )?)?(?:decided|agreed) (?:to |that |on )/i;
const uncertain = /\?|\b(?:tbd|tentative|pending|unresolved|undecided|draft|maybe|perhaps|could|might|should we|to be (?:decided|confirmed)|propos(?:al|ed|e)|under consideration|open question)\b/i;
const noDecision = /\b(?:no (?:decision|agreement|consensus)|(?:not|\w+n['’]t) (?:yet )?(?:decide[ds]?|agree[ds]?|approve[ds]?|final|to be decided))\b/i;

// Prefer an explicit marker to guessing intent from ordinary discussion. Preserve
// the actual claim, including "not" in a decision such as "decided not to ship".
function* claims(body) {
  let fence = '', inList = false;
  let line = 0;
  for (const raw of body.split(/\r\n?|\n/)) {
    line++;
    const trimmed = raw.trim();
    if (fence) {
      if (trimmed.startsWith(fence)) fence = '';
      continue;
    }
    if (/^(?:```|~~~)/.test(trimmed)) {
      fence = trimmed.slice(0, 3);
      continue;
    }
    if (!trimmed || trimmed.length > 900 || trimmed.startsWith('>')) continue;
    const bullet = /^(?:[-*+]|\d+[.)])\s+/;
    const item = bullet.test(trimmed);
    const text = trimmed.replace(bullet, '').replace(/^#{1,6}\s+/, '').replace(/\*\*/g, '').trim();
    if (!item) inList = /^(?:final )?decisions:?$/i.test(text);
    let claim;
    if (label.test(text)) claim = text.replace(label, '');
    else if (declaration.test(text)) claim = text.replace(declaration, '');
    else if (/^(?:we |the team )?(?:decided|agreed) not to /i.test(text))
      claim = text.replace(/^(?:we |the team )?(?:decided|agreed) /i, '');
    else if (item && inList) claim = text;
    if (!claim || uncertain.test(text) || noDecision.test(text)) continue;
    if (/^(?:\[.\]|if |whether |consider |discuss )/i.test(claim)) continue;
    if (!/[\p{L}\p{N}]/u.test(claim) || /[\x00-\x08\x0b-\x1f\x7f]/.test(claim)) continue;
    yield { text: claim, line };
  }
}

const stop = new Set('a an and are as at be by do for from in is of on or the to we will with'.split(' '));

// Avoid reintroducing dismissed, provisional or replaced claims through the note.
export function workingNote(text) {
  const lines = new Set(Array.from(claims(text), (c) => c.line));
  return text.split(/\r\n?|\n/).filter((_, i) => !lines.has(i + 1)).join('\n').trim();
}
const opposites = [
  ['allow', 'block'], ['enable', 'disable'], ['include', 'exclude'], ['optional', 'required'],
  ['increase', 'decrease'], ['keep', 'remove'], ['all', 'only'], ['public', 'private'],
];

function signature(text) {
  const words = normalize(text).replace(/n['’]t\b/g, ' not').match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = new Set(words.filter((w) => !stop.has(w) && !/^\d+$/.test(w)));
  return { terms, values: words.filter((w) => /^\d+$/.test(w)).join(' ') };
}

// This is a check for possible disagreements, never an instruction to replace a record.
function conflict(a, b) {
  const shared = [...a.terms].filter((word) => b.terms.has(word));
  if (shared.length < 2) return false;
  const opposite = opposites.some(([x, y]) =>
    (a.terms.has(x) && b.terms.has(y)) || (a.terms.has(y) && b.terms.has(x)),
  );
  const negated = (s) => ['not', 'never', 'no'].some((word) => s.terms.has(word));
  return opposite || negated(a) !== negated(b) ||
    (a.values && b.values && a.values !== b.values &&
      shared.length >= 0.7 * Math.max(a.terms.size, b.terms.size));
}

const identity = (scope, text) => digest(normalize(scope), key(text));

function findConflicts(active, scope, text) {
  const next = signature(text);
  const area = normalize(scope);
  return active
    .filter((d) => (!area || !d.scope || area === d.scope) && conflict(next, d.signature))
    .map((d) => d.id);
}

function subjects(ws) {
  return currentDecisions(ws).map((d) => ({
    id: d.id, scope: normalize(d.scope), signature: signature(d.text.split('\n', 1)[0]),
  }));
}

export function decisionSuggestions(ws, docs) {
  const seen = new Set(ws.dismissedDecisions ?? []);
  for (const d of ws.decisions ?? []) {
    // Keep accepted and replaced statements from resurfacing as new suggestions.
    seen.add(identity(d.scope, d.text.split('\n', 1)[0]));
    if (d.suggestionKey) seen.add(d.suggestionKey);
  }
  const active = subjects(ws);
  const suggestions = [];
  for (const doc of docs.slice(0, docs[0]?.id === 'note' ? 61 : 60)) {
    if (doc.parked || doc.status === 'superseded' || !doc.text || !doc.id) continue;
    const scope = doc.scope ?? '';
    for (const { line, text } of claims(doc.text)) {
      const content = identity(scope, text);
      if (seen.has(content)) continue;
      seen.add(content);
      const possibleConflictIds = findConflicts(active, scope, text);
      const id = digest(doc.id, doc.version, line, text, scope, possibleConflictIds);
      suggestions.push({ id, sourceId: doc.id, sourceVersion: doc.version, line, text, scope, possibleConflictIds });
      if (suggestions.length === 30) return suggestions;
    }
  }
  return suggestions;
}

// Rebuild from current evidence inside the caller's store.update. Never trust
// submitted text, source location or a replacement selected from another workspace.
export function resolveDecision(ws, docs, { id, choice, replaces, scope }) {
  if (ws.archived) throw Error('Restore this workspace first');
  if (!['accept', 'dismiss'].includes(choice)) throw Error('Choose accept or dismiss');
  const candidate = decisionSuggestions(ws, docs).find((item) => item.id === id);
  if (!candidate) throw Error('Decision suggestion changed. Refresh before reviewing it.');
  const suggestionKey = identity(candidate.scope, candidate.text);
  if (choice === 'dismiss') {
    (ws.dismissedDecisions ??= []).push(suggestionKey);
    return { id, dismissed: true };
  }
  if (scope === undefined) scope = candidate.scope;
  if (typeof scope !== 'string' || scope.length > 500 || /[\x00-\x1f\x7f]/.test(scope))
    throw Error('Enter a single line for scope (up to 500 characters)');
  scope = scope.trim();
  const active = currentDecisions(ws);
  const old = replaces && replaces !== 'keep' ? active.find((d) => d.id === replaces) : null;
  if (replaces && replaces !== 'keep' && !old) throw Error('Choose a current decision to replace');
  const conflicts = new Set(candidate.possibleConflictIds);
  if (scope !== candidate.scope)
    for (const key of findConflicts(subjects(ws), scope, candidate.text)) conflicts.add(key);
  if (conflicts.size && replaces !== 'keep' && !conflicts.has(old?.id))
    throw Error('Choose the conflicting decision to replace, or keep both');
  if (active.some((d) => identity(d.scope, d.text.split('\n', 1)[0]) === identity(scope, candidate.text)))
    throw Error('That decision already exists under this scope');
  const decision = {
    id: 'd' + randomBytes(8).toString('hex'), text: candidate.text, createdAt: Date.now(),
    scope, sourceId: candidate.sourceId, line: candidate.line, sourceVersion: candidate.sourceVersion,
    suggestionKey,
  };
  if (old) {
    old.supersededBy = decision.id;
    decision.replaces = old.id;
  }
  (ws.decisions ??= []).push(decision);
  return decision;
}
