import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { conversations, readConversation, recordConversation } from '../core/conversations.mjs';
import { create, get, update } from '../core/store.mjs';

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'rws-conversations-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  t.mock.property(process, 'env', {
    ...process.env,
    RWS_HOME: join(folder, 'store'),
    CODEX_HOME: join(folder, 'codex'),
    CLAUDE_CONFIG_DIR: join(folder, 'claude'),
  });
  return folder;
}

const old = {
  tool: 'codex',
  threadId: 'thread-001',
  registeredAt: 10,
  id: 'registration',
  blockId: 'pane',
  sessionId: 'session',
  pid: 42,
};

test('backfill survives block replacement and rolls back with the registration', (t) => {
  const { id } = create({ folder: fixture(t) });
  const other = { ...old, blockId: 'other', threadId: 'thread-002', registeredAt: 20 };
  update(id, (ws) => ws.agents.push(old, other));
  const next = { ...old, id: 'replacement', threadId: 'thread-003', registeredAt: 30 };
  update(id, (ws) => {
    recordConversation(ws, next);
    assert.deepEqual(ws.agents, [old, other]);
    ws.agents = [other, next];
  });
  const saved = get(id);
  assert.deepEqual(saved.agents, [other, next]);
  assert.equal(saved.conversations.length, 3);
  assert.deepEqual(
    conversations(saved).map((c) => c.threadId),
    ['thread-003', 'thread-002', 'thread-001'],
  );
  assert.deepEqual(conversations(saved).at(-1), {
    tool: 'codex',
    threadId: 'thread-001',
    firstSeen: 10,
    lastSeen: 10,
    folder: null,
    source: 'rex',
  });
  assert.throws(
    () =>
      update(id, (ws) => {
        recordConversation(ws, { ...next, threadId: 'not-saved' });
        throw Error('abort');
      }),
    /abort/,
  );
  assert.deepEqual(get(id), saved);
});

test('resumes merge across blocks by time and keep tools and observed folders distinct', () => {
  const ws = { folder: '/workspace', agents: [old] };
  recordConversation(ws, { ...old, blockId: 'other', registeredAt: 40, cwd: '/actual' });
  recordConversation(ws, { ...old, registeredAt: 0, cwd: '/earlier' });
  recordConversation(ws, { ...old, tool: 'claude', registeredAt: 20 });
  const shared = { threadId: old.threadId, source: 'rex' };
  assert.deepEqual(conversations(ws), [
    { ...shared, tool: 'codex', firstSeen: 0, lastSeen: 40, folder: '/actual' },
    { ...shared, tool: 'claude', firstSeen: 20, lastSeen: 20, folder: null },
  ]);
  recordConversation(ws, { ...old, registeredAt: 50 });
  assert.equal(conversations(ws)[0].folder, null);
  assert.equal(ws.conversations.length, 2);
});

test('only new registrations get a default time and no cwd is inferred', (t) => {
  t.mock.method(Date, 'now', () => 123);
  const ws = {
    folder: '/workspace',
    lastLaunch: { folder: '/launch' },
    agents: [{ tool: 'codex', threadId: 'legacy' }],
  };
  recordConversation(ws, { tool: 'claude', threadId: 'new', cwd: 'relative/path' });
  assert.deepEqual(conversations(ws), [
    { tool: 'claude', threadId: 'new', firstSeen: 123, lastSeen: 123, folder: null, source: 'rex' },
    { tool: 'codex', threadId: 'legacy', firstSeen: null, lastSeen: null, folder: null, source: 'rex' },
  ]);
});

test('legacy and Herdr history are listed without writing or promoting imported sessions', () => {
  const ws = {
    folder: '/moved',
    agents: [old],
    source: {
      sessions: [
        { session: old.threadId, tool: 'codex', firstSeen: 1, folder: '/original' },
        { session: old.threadId, firstSeen: '2026-01-01T00:00:00Z', folder: '/project' },
        { session: 'undated', tool: '' },
      ],
    },
  };
  const before = structuredClone(ws);
  const seen = Date.UTC(2026, 0, 1);
  const imported = { tool: 'claude', source: 'herdr' };
  assert.deepEqual(conversations(ws), [
    { ...imported, threadId: old.threadId, firstSeen: seen, lastSeen: seen, folder: '/project' },
    { tool: 'codex', threadId: old.threadId, firstSeen: 1, lastSeen: 10, folder: null, source: 'rex' },
    { ...imported, threadId: 'undated', firstSeen: null, lastSeen: null, folder: null },
  ]);
  assert.deepEqual(ws, before);
  ws.conversations = conversations(ws);
  assert.deepEqual(conversations(ws), conversations(before));
  recordConversation(ws, old);
  assert.equal(ws.conversations.length, 1);
  assert.deepEqual(ws.source, before.source);
  assert.deepEqual(conversations(ws), conversations(before));
});

test('damaged references are skipped and invalid registrations leave the workspace intact', () => {
  const ws = {
    agents: [null, { ...old, tool: 'other' }, { ...old, threadId: '../invalid' }],
    source: { sessions: [null, {}, { session: ['thread-001'] }, { session: '' }] },
  };
  assert.deepEqual(conversations(ws), []);
  assert.throws(() => recordConversation(ws, { ...old, threadId: '' }), /Invalid/);
  assert.equal(ws.conversations, undefined);
});

test('recall checks the exact workspace, tool and thread before reading local messages', (t) => {
  fixture(t);
  const { threadId } = old;
  const codex = join(process.env.CODEX_HOME, 'sessions');
  const claude = join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'project');
  mkdirSync(codex, { recursive: true });
  mkdirSync(claude, { recursive: true });
  const message = { type: 'message', role: 'assistant', content: 'Codex answer' };
  const log = JSON.stringify({ type: 'response_item', timestamp: 7, payload: message });
  writeFileSync(join(codex, 'rollout-' + threadId + '.jsonl'), log);
  writeFileSync(
    join(claude, threadId + '.jsonl'),
    JSON.stringify({
      type: 'user',
      sessionId: threadId,
      timestamp: 9,
      message: { role: 'user', content: 'Claude question' },
    }),
  );
  const ws = { agents: [old] };
  const expected = [{ role: 'assistant', text: 'Codex answer', at: 7 }];
  assert.deepEqual(readConversation(ws, 'codex', threadId), expected);
  recordConversation(ws, { ...old, threadId: 'new.thread' });
  ws.agents = [];
  ws.archived = true;
  assert.deepEqual(readConversation(ws, 'codex', threadId), expected);
  assert.throws(() => readConversation({}, 'codex', threadId), /Unknown conversation/);
  assert.throws(() => readConversation(ws, 'claude', threadId), /Unknown conversation/);
  assert.throws(() => readConversation(ws, 'codex', [threadId]), /Unknown conversation/);
  assert.throws(() => readConversation(ws, 'codex', 'new.thread'), /No local transcript/);
  ws.source = { sessions: [{ session: threadId }] };
  assert.deepEqual(readConversation(ws, 'claude', threadId), [
    { role: 'user', text: 'Claude question', at: 9 },
  ]);
  writeFileSync(join(codex, threadId + '.jsonl'), log);
  assert.throws(() => readConversation(ws, 'codex', threadId), /unique/);
});
