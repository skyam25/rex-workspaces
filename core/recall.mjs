import { catchUpPrompt, briefingPrompt } from './catch-up-prompt.mjs';
import { localThreads, localTranscript, recallRoots } from './transcript.mjs';

const threadLimit = 40;
const excerptLimit = 480;
const time = (ms, seconds) => ms ?? (Number.isFinite(seconds) ? seconds * 1000 : null);
const clean = (text) => text.replace(/[\s\x00-\x1f\x7f-\x9f]+/g, ' ').trim();

// Retain references only. A Rex registration takes precedence even after the pane closes.
export function discover(ws) {
  const prior = ws.conversations ?? [];
  const existing = prior.filter((c) => c?.source !== 'local');
  if (prior.length !== existing.length) ws.conversations = existing;
  const roots = recallRoots(ws);
  const warnings = [];
  if (roots.size < (ws.recallFolders?.length ?? 0))
    warnings.push('Some conversation folders are no longer attached or available.');
  if (!roots.size) return warnings;
  const seen = new Set([...existing, ...(ws.agents ?? [])]
    .filter((c) => c?.tool === 'codex').map((c) => c.threadId));
  let rows;
  try { rows = localThreads(ws); }
  catch { return [...warnings, 'Codex history index unavailable. Check CODEX_HOME and local access.']; }
  const refs = [];
  let skipped = 0;
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    if (refs.length === threadLimit) {
      warnings.push('Only the 40 most recent eligible local Codex conversations are shown.');
      break;
    }
    try { localTranscript(row, 0); }
    catch { skipped++; continue; }
    const title = typeof row.title === 'string' ? clean(row.title).slice(0,140) : '';
    refs.push({
      tool: 'codex', source: 'local', threadId: row.id, folder: row.cwd,
      firstSeen: time(row.created_at_ms,row.created_at),
      lastSeen: time(row.updated_at_ms,row.updated_at),
      ...(title ? { title } : {}),
    });
    seen.add(row.id);
  }
  if (skipped) warnings.push(`${skipped} local Codex conversation(s) could not be verified.`);
  if (refs.length) ws.conversations = [...existing, ...refs];
  return warnings;
}

const decision = /\b(?:decid(?:e|ed)|decision|agreed|approved|supersed\w*|correction|replac(?:e|ed)|instead|cancel(?:led|ed)|reverted|let's (?:use|go with)|no longer)\b/i;

// On demand only. Return anchors into the original messages, without persisting excerpts.
export function recall(ws, query = '', excludeThread) {
  if (typeof query !== 'string' || query.length > 1024) throw Error('Use a short recall query');
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0,16);
  const allowed = new Map((ws.conversations ?? []).filter((c) => c?.tool === 'codex')
    .map((c) => [c.threadId,c.folder]));
  if (!allowed.size || !recallRoots(ws).size) return [];
  const hits = [];
  let remaining = threadLimit;
  for (const row of localThreads(ws)) {
    if (row.id === excludeThread || allowed.get(row.id) !== row.cwd) continue;
    if (remaining-- <= 0) break;
    let turns;
    try { turns = localTranscript(row, 256 * 1024); }
    catch { continue; }
    for (const turn of turns) {
      if (!turn.turnId) continue;
      const text = clean(turn.text);
      if (!text || text === catchUpPrompt || text === briefingPrompt || (turn.role === 'assistant' &&
          /^(?:I(?:’|')ll |(?:I am|I['’]m) (?:checking|looking|starting) |::browser-complete)/i.test(text))) continue;
      const lower = text.toLowerCase();
      const matches = terms.map((word) => lower.indexOf(word)).filter((n) => n >= 0);
      if (terms.length && !matches.length) continue;
      const marker = text.search(decision);
      const offset = Math.min(Math.max(0, text.length - excerptLimit),
        Math.max(0, (matches.length ? Math.min(...matches) : marker) - 80));
      const excerpt = (offset ? '…' : '') + text.slice(offset, offset + excerptLimit)
        + (text.length > offset + excerptLimit ? '…' : '');
      const at = typeof turn.at === 'string' ? Date.parse(turn.at) : turn.at;
      hits.push({
        // Prefer the original user statement over an agent paraphrasing the same call.
        score: matches.length * 4 + (marker >= 0 ? 2 : 0) + (!terms.length && turn.role === 'user' ? 1 : 0),
        time: Number.isFinite(at) ? at : time(row.updated_at_ms,row.updated_at),
        item: { threadId: row.id, turnId: turn.turnId, role: turn.role, at: turn.at ?? null, text: excerpt },
      });
    }
  }
  const selected = hits.sort((a,b) => b.score-a.score || b.time-a.time).slice(0,8);
  // For general pickup, group first-hand statements in chronological order.
  // Focused search keeps the most relevant result first.
  if (!terms.length && selected.some(h => h.item.role === 'user'))
    selected.sort((a,b) => Number(b.item.role === 'user') - Number(a.item.role === 'user') || a.time-b.time);
  return selected.map((hit) => hit.item);
}
