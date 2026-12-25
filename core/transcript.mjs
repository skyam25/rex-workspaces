// Read only explicitly selected conversations, or opt-in local history.
import { readdirSync, openSync, closeSync, fstatSync, readSync, constants, realpathSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { digest } from './reading.mjs';

export function recallRoots(ws) {
  const roots = new Set();
  for (const folder of [ws.folder, ...(ws.folders ?? [])]) {
    if (!Array.isArray(ws.recallFolders) || !ws.recallFolders.includes(folder)) continue;
    try {
      if (folder === realpathSync(folder) && statSync(folder).isDirectory()) roots.add(folder);
    } catch { /* A moved or removed folder no longer grants access. */ }
  }
  return roots;
}

const codexHome = () => resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
const sidechain = (s) => /sub[_-]?agent|sidechain|thread_spawn/i.test(JSON.stringify(s ?? ''));
const scaffold = /^\s*(?:# AGENTS\.md instructions\b|<(?:environment_context|instructions|turn_aborted|permissions instructions|user_instructions|subagent_notification|system-reminder|skills_instructions)\b)/i;

function hidden(record) {
  return record?.hidden || record?.is_hidden || record?.isMeta || record?.is_meta ||
    record?.isSidechain || record?.is_sidechain || record?.visibility === 'hidden' ||
    ['analysis','commentary'].includes(record?.channel) || record?.phase === 'commentary';
}

// Select metadata by exact cwd. Never load other projects' messages or previews.
export function localThreads(ws, threadId) {
  const roots = [...recallRoots(ws)];
  if (!roots.length) return [];
  const home = codexHome();
  const index = readdirSync(home, { withFileTypes: true })
    .filter((e) => e.isFile() && /^state_\d+\.sqlite$/.test(e.name))
    .sort((a,b) => b.name.localeCompare(a.name, 'en', { numeric: true }))[0];
  if (!index || realpathSync(home) !== home) throw Error('Codex index unavailable');
  const db = new DatabaseSync(join(home, index.name), { readOnly: true, timeout: 300 });
  try {
    const fields = new Set(db.prepare('PRAGMA table_info(threads)').all().map((col) => col.name));
    const columns = ['source','thread_source','agent_role','agent_nickname','attached_thread_parent_id','title',
      'created_at','created_at_ms','updated_at','updated_at_ms'].filter((key) => fields.has(key));
    const projection = ['id','rollout_path','cwd',...columns].join(',');
    const byTime = fields.has('updated_at_ms') ? 'updated_at_ms' : fields.has('updated_at') ? 'updated_at' : 'id';
    return db.prepare(`SELECT ${projection} FROM threads
      WHERE cwd IN (${roots.map(() => '?').join(',')})
      ${fields.has('archived') ? 'AND archived = 0' : ''}
      ${threadId ? 'AND id = ?' : ''} ORDER BY ${byTime} DESC, id DESC LIMIT 81`)
      .all(...roots, ...(threadId ? [threadId] : []))
      .filter((r) => !r.agent_role && !r.agent_nickname && !r.attached_thread_parent_id &&
        !sidechain(r.source) && !sidechain(r.thread_source) && roots.includes(r.cwd));
  } finally {
    db.close();
  }
}

// Validate session identity again on the same descriptor used for reading turns.
function verify(fd, row) {
  const prefix = Buffer.alloc(256 * 1024);
  let end = 0;
  while (end < prefix.length) {
    const n = readSync(fd, prefix, end, 4096, end);
    if (!n) break;
    const newline = prefix.subarray(end, end+n).indexOf(10);
    if (newline >= 0) { end += newline; break; }
    end += n;
  }
  const record = JSON.parse(prefix.toString('utf8', 0, end));
  const m = record.payload;
  if (record.type !== 'session_meta' || m?.id !== row.id || m.cwd !== row.cwd ||
      sidechain(m.source) || sidechain(m.thread_source) || m.agent_role || m.agent_id || m.agent_nickname ||
      hidden(record) || hidden(m) || m.parent_thread_id || m.attached_thread_parent_id)
    throw Error('Unverified local conversation');
}

export function localTranscript(row, limit = 4 * 1024 * 1024) {
  const file = row.rollout_path;
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(row.id) ||
      !file?.startsWith(join(codexHome(), 'sessions') + sep) ||
      !file.endsWith('.jsonl') || realpathSync(file) !== file)
    throw Error('Invalid local transcript path');
  return readTurns(file, { tool: 'codex', threadId: row.id }, true, row, limit);
}

function locate(root, id, depth) {
  const found = [];
  let remaining = 30000;
  function scan(dir, n) {
    if (n < 0 || remaining <= 0) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (--remaining < 0) throw Error('Transcript directory is too large');
      const file = join(dir, e.name);
      if (e.isDirectory()) scan(file, n - 1);
      else if (e.isFile() && (e.name === id + '.jsonl' || e.name.endsWith('-' + id + '.jsonl')))
        found.push(file);
    }
  }
  scan(root, depth);
  if (found.length !== 1) throw Error('No unique local transcript for this thread');
  return found[0];
}

export function transcript(ws, agent, anchors = false) {
  const id = agent.threadId;
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(id || '') || !['codex', 'claude'].includes(agent.tool))
    throw Error('No local transcript for this agent');
  const codex = agent.tool === 'codex';
  if (agent.source === 'local') {
    const rows = localThreads(ws, id);
    if (!codex || rows.length !== 1 || rows[0].cwd !== agent.folder)
      throw Error('Local conversation no longer available');
    return localTranscript(rows[0]).map(({turnId, ...turn}) => anchors ? { ...turn, turnId } : turn);
  }
  const file = codex
    ? locate(join(codexHome(), 'sessions'), id, 3)
    : locate(join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects'), id, 1);
  return readTurns(file, agent, anchors);
}

function readTurns(file, agent, anchors, row, limit = 4 * 1024 * 1024) {
  const id = agent.threadId;
  const codex = agent.tool === 'codex';
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const turns = [];
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw Error('Invalid transcript');
    if (row) verify(fd, row);
    if (!limit) return [];
    const { size } = stat;
    const buf = Buffer.alloc(Math.min(size, limit));
    const count = readSync(fd, buf, 0, buf.length, size - buf.length);
    for (const line of buf.toString('utf8', 0, count).split('\n')) {
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      if (!rec || typeof rec !== 'object') continue;
      if (hidden(rec) || hidden(rec.payload)) continue;
      if (
        codex
          ? rec.type !== 'response_item' || rec.payload?.type !== 'message'
          : !['user', 'assistant'].includes(rec.type) ||
            rec.sessionId !== id
      )
        continue;
      const { role, content } = codex ? rec.payload : rec.message || {};
      if (!['user', 'assistant'].includes(role)) continue;
      const text =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .filter((c) => ['text', 'input_text', 'output_text'].includes(c?.type) &&
                  typeof c.text === 'string' && !hidden(c) && !(codex && scaffold.test(c.text)))
                .map((c) => c.text)
                .join('\n')
            : '';
      if (codex && scaffold.test(text)) continue;
      if (text.trim()) {
        const turn = { role, text: text.slice(0, 20000), at: rec.timestamp };
        if (anchors) turn.turnId = digest(JSON.stringify([agent.tool, id, line]));
        turns.push(turn);
      }
    }
  } finally {
    closeSync(fd);
  }
  const recent = turns.slice(-100);
  if (anchors) {
    const counts = new Map();
    for (const t of turns) counts.set(t.turnId, (counts.get(t.turnId) || 0) + 1);
    for (const t of recent) if (counts.get(t.turnId) > 1) t.turnId = null;
  }
  return recent;
}
