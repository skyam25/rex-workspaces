import { isAbsolute } from 'node:path';
import { recallRoots, transcript } from './transcript.mjs';

function timestamp(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) value = Date.parse(value);
  return Number.isFinite(value) ? value : null;
}

// Keep only recall metadata. A historical thread is never a Rex delivery target.
function add(index, entry, source) {
  const { tool, threadId } = entry;
  // Registration accepts more IDs than the local transcript reader can locate.
  if (
    !['codex', 'claude'].includes(tool) ||
    typeof threadId !== 'string' ||
    !/^[A-Za-z0-9_.-]{1,200}$/.test(threadId)
  )
    return false;

  const key = tool + ':' + threadId;
  const old = index.get(key);
  const first = timestamp(entry.firstSeen);
  const last = timestamp(entry.lastSeen) ?? timestamp(entry.registeredAt) ?? first;
  const times = [old?.firstSeen, old?.lastSeen, first, last].filter(Number.isFinite);
  // The workspace root and the registering process's cwd need not be the agent's cwd.
  const path = entry.folder ?? entry.cwd;
  const folder = typeof path === 'string' && isAbsolute(path) && !path.includes('\0') ? path : null;
  const registered = source === 'rex' && old?.source === 'local';
  const keepFolder = old && !registered &&
    (source !== old.source || (old.lastSeen ?? -1) > (last ?? -1));
  index.set(key, {
    tool,
    threadId,
    firstSeen: times.length ? Math.min(...times) : null,
    lastSeen: times.length ? Math.max(...times) : null,
    folder: keepFolder ? old.folder : folder,
    source: registered ? 'rex' : old?.source ?? source,
    ...(source === 'local' && (!old || old.source === 'local') && entry.title ? { title: entry.title } : {}),
  });
  return true;
}

function registrations(ws) {
  const index = new Map();
  // A normalized workspace view can also contain Herdr rows from source.sessions.
  for (const row of ws.conversations ?? []) {
    if (row && row.source !== 'herdr' && row.source !== 'local') add(index, row, 'rex');
  }
  for (const agent of ws.agents ?? []) if (agent) add(index, agent, 'rex');
  const allowed = recallRoots(ws);
  for (const row of ws.conversations ?? []) {
    if (row?.source === 'local' && row.tool === 'codex' && allowed.has(row.folder))
      add(index, row, 'local');
  }
  return index;
}

// Call inside store.update before replacing the old registration for this block.
export function recordConversation(ws, agent) {
  const index = registrations(ws);
  if (!add(index, { ...agent, registeredAt: agent?.registeredAt ?? Date.now() }, 'rex'))
    throw Error('Invalid conversation registration');
  ws.conversations = [...index.values()];
}

export function conversations(ws) {
  const index = registrations(ws);
  // Herdr references stay in the import snapshot. Prefer Rex provenance on overlap.
  for (const session of ws.source?.sessions ?? []) {
    if (!session) continue;
    add(
      index,
      {
        tool: session.tool == null || session.tool === '' ? 'claude' : session.tool,
        threadId: session.session,
        firstSeen: session.firstSeen,
        lastSeen: session.lastSeen,
        folder: session.folder,
      },
      'herdr',
    );
  }
  return [...index.values()].sort((a, b) => (b.lastSeen ?? -1) - (a.lastSeen ?? -1));
}

export function readConversation(ws, tool, threadId, anchors = false) {
  const row = conversations(ws).find((c) => c.tool === tool && c.threadId === threadId);
  if (!row) throw Error('Unknown conversation in this workspace');
  return transcript(ws, row, anchors);
}

export function linkTurn(ws, { id, tool, threadId, turnId, relation, unlink = false }) {
  if (ws.archived) throw Error('Restore this workspace first');
  const source = ws.sources?.find((s) => s.id === id);
  if (!source) throw Error('Choose a tracked source');
  if (typeof unlink !== 'boolean' || typeof turnId !== 'string' || !turnId)
    throw Error('Choose a unique turn');
  const threads = source.threads ?? [];
  const index = threads.findIndex((t) =>
    t.tool === tool && t.threadId === threadId && t.turnId === turnId);
  if (unlink) {
    if (index < 0) throw Error('Unknown turn link');
    threads.splice(index, 1);
    return source;
  }
  if (!['produced', 'reviewed', 'informed'].includes(relation)) throw Error('Choose a relationship');
  const turn = readConversation(ws, tool, threadId, true).find((t) => t.turnId === turnId);
  if (!turn) throw Error('Turn unavailable. Refresh conversation history.');
  const entry = { tool, threadId, turnId, relation, at: timestamp(turn.at), role: turn.role };
  threads[index < 0 ? threads.length : index] = entry;
  source.threads = threads;
  return source;
}
