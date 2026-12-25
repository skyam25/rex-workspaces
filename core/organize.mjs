// Build a virtual hierarchy. No file is moved, edited or treated as an accepted decision.
import { readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { claims } from './decisions.mjs';
import { digest, readProse, semanticStamp } from './reading.mjs';
import { dependency, local, track } from './sources.mjs';
import * as store from './store.mjs';
import { discover as findHistory } from './recall.mjs';

const supported = /\.(md|mdx|markdown|adoc|rst|txt|csv|tsv|xlsx?|pptx?|docx?|pdf)$/i;
const ignore = /^(?:node_modules|vendor|build|target|coverage|dist|deriveddata|__pycache__|venv|private|secrets?|credentials?|passwords?|tokens?)(?:$|[._ -])/i;
const controls = /[\x00-\x1f\x7f]/;
const inside = (root, path) => path === root || path.startsWith(root + sep);

export function setOrganization(ws, { folder = ws.folder, enabled }) {
  if (ws.archived) throw Error('Restore this workspace first');
  if (typeof enabled !== 'boolean' || ![ws.folder, ...(ws.folders ?? [])].includes(folder))
    throw Error('Choose an attached workspace folder and whether to organize it.');
  if (enabled && (dirname(folder) === folder || realpathSync(folder) !== folder))
    throw Error('Choose a project folder that has not moved.');
  const roots = new Set(ws.organizedFolders ?? []);
  if (enabled) roots.add(folder);
  else roots.delete(folder);
  ws.organizedFolders = [...roots];
}

function discover(ws, root, paths, stats) {
  const todo = [root];
  let visited = 0;
  while (todo.length) {
    const dir = todo.pop();
    let entries;
    try {
      if (realpathSync(dir) !== dir || inside(store.home(), dir)) throw Error();
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      stats.warnings.push('Could not check ' + dir);
      continue;
    }
    for (const e of entries) {
      if (++visited > 20000) {
        stats.warnings.push('Discovery stopped at 20,000 entries in ' + root + '. Choose a smaller folder.');
        return;
      }
      if (e.name.startsWith('.') || ignore.test(e.name) || controls.test(e.name) || e.isSymbolicLink()) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (!inside(store.home(), path)) todo.push(path);
      } else if (e.isFile() && supported.test(e.name) && !paths.has(path)) {
        try {
          if (realpathSync(path) !== path) continue;
          const source = track(ws, { path });
          source.automatic = true;
          paths.add(path);
          stats.newCount++;
        } catch { stats.warnings.push('Could not track ' + path); }
      }
    }
  }
}

function classify(s, text, candidates) {
  const label = [s.kind, s.title, text.split('\n', 1)[0]?.slice(0, 180)].join(' ').replace(/[_-]/g, ' ');
  if (/\.(csv|tsv|xlsx?)$/i.test(s.path)) return 'Data';
  if (/\.(pptx?)$/i.test(s.path) || /\b(slides?|deck|presentation)\b/i.test(label)) return 'Presentations';
  if (/\b(prds?|requirements?|specification|spec)\b/i.test(label)) return 'Requirements';
  if (/\b(product requirements|working prd)\b/i.test(text.slice(0, 500))) return 'Requirements';
  if (/\b(interviews?|research|stud(y|ies)|survey|participant|experiment|findings|validation)\b/i.test(label)) return 'Research';
  if (/\b(meeting|minutes|sync|council|steering|agenda|standup|transcript|workshop)\b/i.test(label)) return 'Meetings';
  if (/\b(chat|thread|messages?|slack)\b/i.test(label)) return 'Conversations';
  if (/\b(dataset|metrics?|data dictionary|measurements?|analytics|definition)\b/i.test(label)) return 'Data';
  if (candidates.length) return 'Decisions';
  if (/\b(slide \d+)\b/i.test(text)) return 'Presentations';
  return 'Notes';
}

// Only infer references from actual filenames. A basename shared by multiple folders
// is ambiguous unless the document supplies an explicit relative path.
function mentions(text) {
  const names = new Set();
  for (const m of text.matchAll(/\]\(([^)\n]+)\)|[`"']([^`"'\n]{1,300})[`"']|([\p{L}\p{N}_.\/-]+\.[a-z0-9]{2,8})\b/giu)) {
    const name = (m[1] || m[2] || m[3]).split('#')[0];
    if (supported.test(name) && !name.includes('://')) names.add(name);
  }
  return [...names];
}

function scan(ws, cache) {
  const stats = { newCount: 0, changedCount: 0, indexedCount: 0, warnings: [] };
  if (ws.archived) return stats;
  if (ws.recallFolders?.length) stats.warnings.push(...findHistory(ws));
  const roots = (ws.organizedFolders ?? []).filter(f => [ws.folder, ...(ws.folders ?? [])].includes(f));
  const paths = new Set((ws.sources ?? []).map(s => s.path));
  for (const root of roots) discover(ws, root, paths, stats);
  const byPath = new Map(), byName = new Map();
  const active = [];
  const batch = Date.now();
  for (const s of ws.sources ?? []) {
    if (/^https?:/i.test(s.path)) continue;
    byPath.set(s.path, s);
    const name = basename(s.path);
    byName.set(name, byName.has(name) ? null : s);
    if (s.parked || s.delivered || s.status !== 'current') continue;
    let file;
    try { file = local(ws, s.path); } catch {}
    if (!file || file.path !== s.path) {
      delete cache[s.id];
      continue;
    }
    const saved = cache[s.id];
    if (saved?.raw !== file.stamp) {
      const read = readProse(file.path, file.stamp);
      const text = read.text ?? '';
      const candidates = [...claims(text)];
      const stamp = semanticStamp(file.path, file.stamp, read);
      cache[s.id] = {
        raw: file.stamp, stamp, version: text && digest(text), claims: candidates,
        reason: read.reason ?? (!text.trim() ? 'Empty file' : undefined),
        names: mentions(text), category: classify(s, text, candidates),
        topic: text.match(/^(?:topic|workstream|initiative)\s*:\s*([^\r\n]{1,90})$/im)?.[1]?.trim(),
        indexedAt: batch,
      };
      if (saved && saved.stamp !== stamp) stats.changedCount++;
      stats.indexedCount++;
    }
    const root = roots.find(f => inside(f, s.path));
    if (root) {
      s.category = cache[s.id].category;
      const parent = relative(root,dirname(s.path)).split(sep)[0];
      s.topic = s.scope || cache[s.id].topic || parent || '';
      active.push(s);
    }
  }
  for (const s of active) {
    const existing = new Map((s.inferred ?? []).map(edge => [edge.id,edge]));
    const links = new Map();
    for (const name of cache[s.id].names) {
      const target = name.includes('/') ? byPath.get(resolve(dirname(s.path), name)) : byName.get(name);
      if (!target || target===s || target.id===s.from || s.inputs?.some(e => e.id===target.id)) continue;
      const id = target.id;
      links.set(id, existing.get(id) ?? { id, upstream: dependency(target, cache[id]?.stamp ?? target.baseline) });
    }
    if (links.size || s.inferred) s.inferred = [...links.values()];
  }
  return stats;
}

export function refresh(id) {
  const ws = store.get(id);
  if (ws.archived || (!ws.organizedFolders?.length && !ws.sources?.length && !ws.recallFolders?.length)) return ws;
  try {
    return store.indexed(id, scan);
  } catch (err) {
    if (!['EPERM','EACCES','EROFS'].includes(err.code) && !/readonly database/i.test(err.message)) throw err;
    // Read-only agents can inspect the same evidence without writing a cache.
    Object.defineProperty(ws, '_memory', { value: {} });
    ws.organization = scan(ws, ws._memory);
    return ws;
  }
}
