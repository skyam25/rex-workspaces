import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { local, sourceList, setParked } from './sources.mjs';
import { readProse, digest } from './reading.mjs';
import { decisionSuggestions } from './decisions.mjs';
import { findOverlaps } from './similarity.mjs';

const helper = fileURLToPath(new URL('../integrations/embeddings.swift', import.meta.url));
const vectors = new Map();
const available = () => process.platform === 'darwin' && process.env.RWS_EMBEDDINGS !== 'off' &&
  existsSync('/usr/bin/swift') && spawnSync('/usr/bin/xcode-select', ['-p'], { timeout: 500 }).status === 0;

// Only sampled text crosses a local stdin pipe. No text in argv, subprocess
// diagnostics, cache keys or stored records. A cold or unavailable model is optional.
export function embed(docs) {
  if (docs.length < 2 || !available()) return false;
  const samples = docs.map(({ text }) => {
    const parts = text.slice(0, 32768).split(/[.!?\n]+/u)
      .map((s) => s.replace(/^[#*\s-]+/, '').trim().slice(0, 280)).filter((s) => s.length >= 15);
    if (parts.length <= 6) return parts;
    return Array.from({ length: 6 }, (_, i) => parts[Math.round(i * (parts.length - 1) / 5)]);
  });
  const keys = samples.map((s) => digest(JSON.stringify(s)));
  const missing = samples.flatMap((s, i) => s.length && !vectors.has(keys[i]) ? [i] : []);
  if (missing.length) {
    try {
      const result = spawnSync('/usr/bin/swift', [helper], {
        input: JSON.stringify(missing.map((i) => samples[i])),
        timeout: 3500, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8',
      });
      if (result.status !== 0) return false;
      const batch = JSON.parse(result.stdout);
      if (!Array.isArray(batch) || batch.length !== missing.length) return false;
      missing.forEach((i, j) => {
        if (Array.isArray(batch[j]) && batch[j].length) vectors.set(keys[i], batch[j]);
      });
    } catch {
      return false;
    }
  }
  docs.forEach((doc, i) => { doc.vector = vectors.get(keys[i]); });
  while (vectors.size > 180) vectors.delete(vectors.keys().next().value);
  return docs.filter((d) => d.vector).length >= 2;
}

export function evidence(ws, sources = sourceList(ws), { bodies = false } = {}) {
  const docs = [], skipped = [];
  for (const s of sources) {
    if (s.parked || s.delivered || s.status !== 'current') continue;
    let reason;
    if (s.freshness === 'unverified') reason = 'Link only';
    else if (s.freshness === 'missing') reason = 'Unavailable';
    else {
      try {
        const { path, stamp } = local(ws, s.path);
        if (path !== s.path) throw Error('Moved');
        // Stable across cache hits and a subsequent uncached review transaction.
        const modified = Number(stamp.split(':')[3]) / 1e6;
        const priorityTime = Math.max(s.createdAt ?? 0, modified);
        const cached = ws._memory?.[s.id];
        const hit = cached?.raw === stamp;
        if (!bodies && hit && !cached.reason) {
          docs.push({ ...s, version: cached.version, claims: cached.claims, priorityTime });
          continue;
        }
        const file = hit && cached.reason ? { reason: cached.reason } : readProse(path, stamp);
        if (file.text?.trim()) {
          const from = [s.from, ...(s.inputs ?? []).map((i) => i.id)].filter(Boolean);
          docs.push({ ...s, from, text: file.text, version: digest(file.text), priorityTime });
        } else reason = file.reason || 'Empty file';
      } catch {
        reason = 'Unavailable';
      }
    }
    if (reason) skipped.push({ id: s.id, reason });
  }
  // Present new candidates first, independently of the duplicate matching budget.
  docs.sort((a,b) => b.priorityTime - a.priorityTime);
  return { docs, skipped };
}

export function decisionDocs(ws, docs) {
  if (!ws.note?.trim()) return docs;
  return [{ id: 'note', title: 'Current note', version: digest(ws.note), text: ws.note }, ...docs];
}

// Only decorate the response. Stored citations retain their original version.
export function checkCitations(ws) {
  const cited = new Set(ws.decisions.filter((d) => d.sourceVersion).map((d) => d.sourceId));
  if (!cited.size) return;
  const relevant = (ws.sources ?? []).filter((s) => cited.has(s.id));
  const { docs } = evidence(ws, relevant);
  const versions = new Map(decisionDocs(ws, docs).map((d) => [d.id, d.version]));
  for (const d of ws.decisions) {
    if (d.sourceVersion) d.citationChanged = versions.get(d.sourceId) !== d.sourceVersion;
  }
}

const pair = (left, right) => [left, right].sort().join(':');
export function insights(ws, sources = sourceList(ws)) {
  const { docs, skipped } = evidence(ws, sources);
  const matches = new Map(docs.map((d) => [d.id, d]));
  // Limit the quadratic pass to likely deliverables. Compare exact text across
  // the full project, including records outside that window.
  const isDeliverable = s => ['Presentations','Requirements','Research','Data'].includes(s.category);
  const priority = s => Number(s.affected) * 4 + Number(s.freshness === 'changed') * 2 +
    Number(isDeliverable(s));
  const pool = docs.slice().sort((a,b) => priority(b) - priority(a)).slice(0,60);
  const sample = evidence(ws,pool,{bodies:true}).docs;
  const native = embed(sample);
  const originals = new Map(), exact = [];
  for (const doc of docs) {
    const other = originals.get(doc.version);
    if (!other) originals.set(doc.version,doc);
    else if (![other.from].flat().includes(doc.id) && ![doc.from].flat().includes(other.id) &&
        !doc.inputs?.some(e => e.id === other.id) && !other.inputs?.some(e => e.id === doc.id))
      exact.push({left:other.id,right:doc.id,score:1,reason:'Identical text in both sources.'});
  }
  const duplicates = [];
  // Filter prior resolutions before limiting the visible suggestions.
  const seen = new Set();
  // Recurring meetings often share more boilerplate than two drafts of a PRD.
  // Give matching deliverables a slot before repeated minutes fill the view.
  const sameKind = ({ left, right }) => isDeliverable(matches.get(left)) &&
    matches.get(left).category === matches.get(right).category;
  const overlaps = findOverlaps(sample, Infinity).sort((a,b) => Number(sameKind(b)) - Number(sameKind(a)));
  for (const hit of [...exact, ...overlaps]) {
    const { left, right } = hit;
    const key = pair(left, right);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = digest(JSON.stringify([key, ...[left, right].sort().map((k) => matches.get(k).version)]));
    if (ws.dismissedPairs?.[key] === id || ws.relatedPairs?.includes(key)) continue;
    duplicates.push({ ...hit, id });
    if (duplicates.length === 10) break;
  }
  return {
    duplicates, skipped, similarityOmitted: docs.length - sample.length,
    suggestions: decisionSuggestions(ws, decisionDocs(ws, docs)),
    method: native ? 'Apple English embeddings and local text' : 'Local text and shared concepts',
  };
}

export function resolveDuplicate(ws, { id, choice, keep }) {
  if (ws.archived) throw Error('Restore this workspace first');
  const match = insights(ws).duplicates.find((hit) => hit.id === id);
  if (!match) throw Error('Match changed. Refresh before reviewing it.');
  const { left, right } = match;
  const key = pair(left, right);
  if (choice === 'keep') {
    if (keep !== left && keep !== right) throw Error('Choose a source from this pair');
    setParked(ws, keep === left ? right : left, true);
  } else if (choice === 'related') {
    (ws.relatedPairs ??= []).push(key);
  } else if (choice === 'dismiss') {
    (ws.dismissedPairs ??= {})[key] = id;
  } else throw Error('Unknown resolution');
  return { left, right, choice };
}
