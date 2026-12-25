// Only read conversation records for an explicitly chosen thread, never index tool calls.
import { readdirSync, openSync, closeSync, fstatSync, readSync, constants } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { digest } from './reading.mjs';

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
  const file = codex
    ? locate(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions'), id, 3)
    : locate(join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects'), id, 1);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const turns = [];
  try {
    const { size } = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
    const count = readSync(fd, buf, 0, buf.length, size - buf.length);
    for (const line of buf.toString('utf8', 0, count).split('\n')) {
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      if (!rec || typeof rec !== 'object') continue;
      if (
        codex
          ? rec.type !== 'response_item' || rec.payload?.type !== 'message'
          : rec.isMeta ||
            rec.isSidechain ||
            !['user', 'assistant'].includes(rec.type) ||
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
                .filter((c) => ['text', 'input_text', 'output_text'].includes(c?.type))
                .map((c) => c.text)
                .join('\n')
            : '';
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
