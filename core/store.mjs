import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { currentDecisions } from './decisions.mjs';

export const home = () =>
  resolve(process.env.RWS_HOME || join(homedir(), '.local/state/rex-workspaces'));
export const statuses = ['todo', 'doing', 'waiting', 'done'];
const uid = (prefix) => prefix + randomBytes(8).toString('hex');
const database = () => join(home(), 'workspaces.sqlite');

// One JSON record per workspace preserves extension data. BEGIN IMMEDIATE serializes
// read-modify-write across hooks, the CLI and the companion, even on first creation.
function transaction(write, run) {
  if (write) {
    mkdirSync(home(), { recursive: true, mode: 0o700 });
    closeSync(
      openSync(database(), constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600),
    );
  }
  const db = new DatabaseSync(database(), { readOnly: !write, timeout: 5000 });
  const pending = [];
  try {
    if (write) {
      db.exec('CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, data TEXT NOT NULL)');
      db.exec('BEGIN IMMEDIATE');
    } else if (
      !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspaces'").get()
    ) {
      // A reader may have raced the very first opening of the state file.
      return null;
    }
    const result = run(db, pending);
    if (write) db.exec('COMMIT');
    return result;
  } catch (error) {
    for (const folder of pending) rmSync(folder, { recursive: true, force: true });
    throw error;
  } finally {
    db.close(); // rolls back an unfinished transaction and releases its lock
  }
}

function lookup(db, id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid workspace ID');
  const row = db.prepare('SELECT data FROM workspaces WHERE id=?').get(id);
  return row ? JSON.parse(row.data) : null;
}

function required(workspace, id) {
  if (!workspace) throw new Error('Unknown workspace ' + id);
  return workspace;
}

export function list() {
  if (!existsSync(database())) return [];
  return (
    transaction(false, (db) =>
      db
        .prepare('SELECT data FROM workspaces')
        .all()
        .map((r) => JSON.parse(r.data))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    ) ?? []
  );
}

export function get(id) {
  return required(existsSync(database()) && transaction(false, (db) => lookup(db, id)), id);
}

function string(value, label, max = 200_000) {
  if (typeof value !== 'string' || value.includes('\0') || value.length > max)
    throw new Error(label + ' must be text of at most ' + max + ' characters');
  return value;
}

function title(value, label) {
  const text = string(value, label, 500).trim();
  if (!text || /[\u0000-\u001f\u007f]/.test(text)) throw new Error('Enter a single line for ' + label);
  return text;
}

function blank(id, name, folder) {
  if (typeof folder !== 'string' || !folder.trim()) throw new Error('Choose a project directory');
  const path = realpathSync(folder);
  if (!statSync(path).isDirectory()) throw new Error('Choose a project directory');
  return {
    id,
    name: title(name ?? basename(path), 'workspace name'),
    folder: path,
    archived: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    note: '',
    tasks: [],
    decisions: [],
    artifacts: [],
    agents: [],
    reviews: [],
    sessionId: null,
  };
}

function change(db, ws, mutate) {
  const { id, sessionId } = ws;
  if (mutate(ws)?.then) throw new Error('Workspace updates must be synchronous');
  if (ws.id !== id) throw new Error('Workspace ID cannot change');
  // Serialize claims with the same transaction as the update, including new workspaces.
  if (ws.sessionId && ws.sessionId !== sessionId &&
      db.prepare("SELECT 1 FROM workspaces WHERE id <> ? AND json_extract(data,'$.sessionId') = ?")
        .get(id,ws.sessionId))
    throw Error('This Rex session is already linked. Unlink its workspace first.');
  ws.updatedAt = Date.now();
  db.prepare('INSERT OR REPLACE INTO workspaces(id,data) VALUES(?,?)').run(id, JSON.stringify(ws));
  return ws;
}

// An import gets one deterministic ID and one transaction, including all file copies.
// Repeating it can never overwrite work done after the first import.
export function initialize(id, { name, folder }, populate) {
  return transaction(
    true,
    (db, pending) =>
      lookup(db, id) ??
      change(db, blank(id, name, folder), (ws) =>
        populate(ws, (data) => copyArtifact(ws, data, pending)),
      ),
  );
}

export function create(input, populate = () => {}) {
  return initialize(uid('w'), input, populate);
}

export function update(id, mutate) {
  return transaction(true, (db) => change(db, required(lookup(db, id), id), mutate));
}

// Keep derived evidence separate from the public workspace and conversation payloads.
// A refresh must not overwrite a concurrent review or reorder unchanged workspaces.
export function indexed(id, scan) {
  return transaction(true, (db) => {
    const ws = required(lookup(db, id), id);
    db.exec('CREATE TABLE IF NOT EXISTS evidence_cache (workspace TEXT PRIMARY KEY, data TEXT NOT NULL)');
    const row = db.prepare('SELECT data FROM evidence_cache WHERE workspace=?').get(id);
    const cache = row ? JSON.parse(row.data) : {};
    Object.defineProperty(ws, '_memory', { value: cache });
    const before = JSON.stringify(ws);
    const result = scan(ws, cache);
    if (before !== JSON.stringify(ws)) change(db, ws, () => {});
    const next = JSON.stringify(cache);
    if (row?.data !== next)
      db.prepare('INSERT OR REPLACE INTO evidence_cache(workspace,data) VALUES(?,?)').run(id, next);
    return Object.assign(ws, { organization: result });
  });
}

// Read a bounded regular file without following a final symlink or hanging on a FIFO.
export function readFile(path, limit = 64 * 1024 * 1024) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error('Expected a regular file');
    if (info.size > limit) throw new Error('File exceeds ' + limit + ' bytes');
    const buffer = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, offset);
      if (!count) throw new Error('File changed during copy');
      offset += count;
    }
    return buffer;
  } finally {
    closeSync(fd);
  }
}

function copyArtifact(ws, { path, title: name }, pending) {
  const id = uid('a');
  const source = resolve(path);
  const label = title(name ?? basename(source), 'artifact title');
  const bytes = readFile(source);
  let root = realpathSync(home());
  for (const part of ['artifacts', ws.id]) {
    root = join(root, part);
    mkdirSync(root, { recursive: true, mode: 0o700 });
    if (realpathSync(root) !== root) throw new Error('Unexpected artifact folder link');
  }
  const folder = join(root, id);
  mkdirSync(folder, { mode: 0o700 });
  pending.push(folder);
  const file = join(folder, basename(source));
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o600, flush: true });
  const artifact = { id, title: label, path: file, size: bytes.length, createdAt: Date.now() };
  ws.artifacts.push(artifact);
  return artifact;
}

export function artifactPath(workspace, id) {
  const item = workspace.artifacts.find((x) => x.id === id);
  if (!item || !/^[a-zA-Z0-9_-]+$/.test(workspace.id) || !/^a[0-9a-f]{16}$/.test(id))
    throw new Error('Unknown artifact');
  const prefix = join(realpathSync(home()), 'artifacts', workspace.id, id) + sep;
  const file = realpathSync(item.path);
  if (!file.startsWith(prefix) || !statSync(file).isFile()) throw new Error('Invalid artifact path');
  return file;
}

function setStatus(value) {
  if (!statuses.includes(value)) throw new Error('Task status must be one of ' + statuses.join(', '));
  return value;
}

// Reuse the same record validation inside a single reviewed catch-up transaction.
export function editRecord(ws, action, data) {
  const now = Date.now();
  switch (action) {
    case 'task.add':
      if (ws.archived) throw Error('Restore this workspace first');
      ws.tasks.push({
        id: uid('t'),
        title: title(data.title, 'task title'),
        detail: string(data.detail ?? '', 'Task details'),
        status: setStatus(data.status ?? 'todo'),
        createdAt: now,
        updatedAt: now,
      });
      break;
    case 'task.edit': {
      const item = ws.tasks.find((x) => x.id === data.id);
      if (!item) throw new Error('Unknown task ' + data.id);
      if (data.expectedStatus !== undefined && (item.status !== data.expectedStatus || ws.archived))
        throw new Error('Task changed. Check its status before moving it.');
      if (data.title !== undefined) item.title = title(data.title, 'task title');
      if (data.detail !== undefined) item.detail = string(data.detail, 'Task details');
      if (data.status !== undefined) item.status = setStatus(data.status);
      item.updatedAt = now;
      break;
    }
    case 'decision.add': {
      if (ws.archived) throw Error('Restore this workspace first');
      const text = string(data.text, 'Decision').trim();
      if (!text) throw new Error('Enter a decision');
      const decision = { id: uid('d'), text, createdAt: now };
      if (data.scope) {
        const scope = string(data.scope, 'Scope', 500).trim();
        if (/[\x00-\x1f\x7f]/.test(scope)) throw Error('Enter a single line for scope');
        decision.scope = scope;
      }
      if (data.replaces) {
        const prior = currentDecisions(ws).find((d) => d.id === data.replaces);
        if (!prior) throw Error('Choose a current decision to replace');
        prior.supersededBy = decision.id;
        decision.replaces = prior.id;
      }
      ws.decisions.push(decision);
      break;
    }
    case 'note.set':
      if (data.previous !== undefined && ws.note !== data.previous)
        throw Error('This note changed in another window. Copy your changes and refresh.');
      ws.note = string(data.text, 'Current note');
      break;
    default:
      throw Error('Unknown workspace action ' + action);
  }
}

export function perform(id, action, data = {}) {
  return transaction(true, (db, pending) =>
    change(db, required(lookup(db, id), id), (ws) => {
      switch (action) {
        case 'archive':
          if (typeof data.archived !== 'boolean') throw new Error('Archived must be true or false');
          ws.archived = data.archived;
          break;
        case 'artifact.add':
          copyArtifact(ws, data, pending);
          break;
        case 'rename':
          ws.name = title(data.name, 'workspace name');
          break;
        default:
          editRecord(ws, action, data);
      }
    }),
  );
}

export function search(id, query = '') {
  const ws = get(id);
  const words = string(query, 'Search query', 1024).toLowerCase().split(/\s+/).filter(Boolean);
  const hits = [];
  const add = (kind, id, title, parts, at) => {
    const detail = parts.filter(Boolean).join(' · ');
    const body = [kind, id, title, detail].join(' ').toLowerCase();
    if (!words.every((word) => body.includes(word))) return;
    const index = Math.max(0, detail.toLowerCase().indexOf(words[0] || '') - 75);
    hits.push({ kind, id, title, detail: (index ? '…' : '') + detail.slice(index, index + 500), at });
  };
  if (ws.note) add('note', ws.id, 'Current note', [ws.note], ws.updatedAt);
  for (const t of ws.tasks) add('task', t.id, t.title, [t.status, t.detail], t.updatedAt);
  for (const d of ws.decisions) {
    const [headline, ...rest] = d.text.split('\n');
    add('decision', d.id, headline.slice(0, 160),
      [d.scope, d.supersededBy && 'Superseded', d.sourceId, headline.slice(160), ...rest], d.createdAt);
  }
  for (const a of ws.artifacts) add('artifact', a.id, a.title, [basename(a.path)], a.createdAt);
  for (const s of ws.sources ?? [])
    add('source', s.id, s.title, [s.scope, s.kind, s.status, s.path, s.relation, s.from,
      ...(s.inputs ?? []).flatMap((i) => [i.section, i.id]),
      ...(s.threads ?? []).flatMap((t) => [t.relation, t.threadId])], s.createdAt);
  for (const c of ws.conversations ?? []) {
    if (!ws.agents.some((a) => a.tool === c.tool && a.threadId === c.threadId))
      add('conversation', c.tool + ':' + c.threadId, c.tool, [c.threadId, c.folder], c.lastSeen);
  }
  for (const a of ws.agents) add('agent', a.id, a.tool, [a.threadId, a.blockId], a.registeredAt);
  for (const a of ws.source?.sessions ?? []) {
    if (a.session)
      add('session', a.session, a.tool ?? 'Claude', ['Herdr history', a.session, a.folder], a.firstSeen);
  }
  for (const r of ws.reviews)
    add(
      'review',
      r.id,
      r.title,
      [r.question, r.notes, r.feedback, ...(r.comments ?? []).map((c) => c.text)],
      r.updatedAt,
    );
  return hits.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}
