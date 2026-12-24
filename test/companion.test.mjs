import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, pasteReview } from '../core/actions.mjs';
import { create, get, update } from '../core/store.mjs';
import { serve } from '../core/server.mjs';
import { transcript } from '../core/transcript.mjs';

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'rws-api-'));
  const folder = join(temp, 'project');
  mkdirSync(folder);
  const paths = {
    RWS_HOME: join(temp, 'data'),
    RWS_REX: join(temp, 'disabled'),
    CODEX_HOME: join(temp, 'codex'),
    CLAUDE_CONFIG_DIR: join(temp, 'claude'),
  };
  const prior = Object.entries(paths).map(([name]) => [name, process.env[name]]);
  Object.assign(process.env, paths);
  t.after(() => {
    for (const [name, value] of prior) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(temp, { recursive: true, force: true });
  });
  return create({ name: 'Companion', folder });
}

async function api(t, id) {
  const { server, url } = await serve({ id });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { origin, hash } = new URL(url);
  const token = new URLSearchParams(hash.slice(1)).get('token');
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json', origin };
  assert.equal(server.address().address, '127.0.0.1');
  return (input, overrides = {}) =>
    new Promise((ok, fail) => {
      const body = typeof input === 'string' ? input : JSON.stringify({ id, ...input });
      const req = request(
        origin + '/api',
        { method: 'POST', headers: { ...headers, ...overrides } },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('error', fail);
          res.on('end', () =>
            ok({ code: res.statusCode, body: Buffer.concat(chunks).toString(), headers: res.headers }),
          );
        },
      );
      req.on('error', fail);
      req.end(body);
    });
}

test('loopback API validates host, origin, token, content type, request size and JSON', async (t) => {
  const ws = fixture(t);
  const post = await api(t, ws.id);
  const write = { action: 'note.set', data: { text: 'Private' } };
  for (const headers of [
    { host: 'other.example' },
    { origin: 'https://other.example' },
    { origin: 'null' },
    { authorization: '' },
    { authorization: 'Bearer abc' },
    { 'content-type': 'text/plain' },
  ]) {
    assert.equal((await post(write, headers)).code, 403);
  }
  assert.equal((await post('invalid json')).code, 400);
  assert.equal((await post({ action: 'note.set', data: { text: 'x'.repeat(2_000_001) } })).code, 413);
  assert.equal(get(ws.id).note, '');
  const result = await post(write);
  assert.equal(result.code, 200);
  assert.equal(JSON.parse(result.body).note, 'Private');
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.match(result.headers['content-security-policy'], /frame-ancestors 'none'/);
});

test('API only downloads known local copies and rejects path escapes', async (t) => {
  const ws = fixture(t);
  const post = await api(t, ws.id);
  const file = join(ws.folder, 'sample.txt');
  const outside = join(ws.folder, '..', 'outside.txt');
  writeFileSync(file, 'Original');
  writeFileSync(outside, 'Unrelated');
  symlinkSync(outside, join(ws.folder, 'link'));
  for (const path of ['../outside.txt', 'link']) {
    assert.equal((await post({ action: 'artifact.add', data: { path } })).code, 400);
  }
  const saved = await post({ action: 'artifact.add', data: { path: 'sample.txt' } });
  assert.equal(saved.code, 200);
  const artifact = JSON.parse(saved.body).artifacts[0];
  writeFileSync(file, 'Replacement');
  const download = { action: 'artifact.download', data: { id: artifact.id } };
  const result = await post(download);
  assert.equal(result.code, 200);
  assert.equal(result.body, 'Original');
  assert.equal(result.headers['content-disposition'], 'attachment');
  assert.equal(result.headers['content-type'], 'application/octet-stream');
  assert.equal((await post({ ...download, data: { id: '../../file' } })).code, 400);
  const another = create({ name: 'Second', folder: ws.folder });
  assert.equal((await post({ ...download, id: another.id })).code, 400);
  update(ws.id, (w) => {
    w.artifacts[0].path = outside;
  });
  assert.equal((await post(download)).code, 400);
});

function makeReview(id) {
  const agent = {
    id: 'a123',
    blockId: 'b',
    sessionId: 's',
    pid: 33,
    tool: 'claude',
    threadId: '11112222',
  };
  update(id, (w) => {
    w.sessionId = agent.sessionId;
    w.agents.push(agent);
  });
  const review = dispatch({
    action: 'review.start',
    id,
    data: {
      type: 'ask',
      question: 'Choose a color',
      agentId: agent.id,
    },
  }).reviews[0];
  const ready = dispatch({
    action: 'review.finish',
    id,
    data: { id: review.id, revision: review.revision, notes: 'Teal' },
  }).reviews[0];
  return { agent, ready, data: { id: ready.id, revision: ready.revision } };
}

test('paste checks the original registration, review revision, current session and archive state', (t) => {
  const { id } = fixture(t);
  const { agent, data } = makeReview(id);
  let calls = 0;
  const deliver = () => {
    calls++;
    return { drafted: true };
  };
  assert.throws(() => pasteReview(id, { ...data, revision: 0 }, deliver), /changed/i);
  for (const key of Object.keys(agent)) {
    update(id, (w) => {
      w.agents = [{ ...agent, [key]: 'different' }];
    });
    assert.throws(() => pasteReview(id, data, deliver), /unavailable/i);
  }
  update(id, (w) => {
    w.agents = [agent];
    w.sessionId = 'replacement';
  });
  assert.throws(() => pasteReview(id, data, deliver), /unavailable/i);
  update(id, (w) => {
    w.sessionId = agent.sessionId;
    w.archived = true;
  });
  assert.throws(() => pasteReview(id, data, deliver), /unavailable/i);
  assert.equal(calls, 0);
  assert.equal(get(id).reviews[0].status, 'ready');
});

test('paste keeps failed drafts available and consumes a successful revision once', (t) => {
  const { id } = fixture(t);
  const { agent, data, ready } = makeReview(id);
  assert.throws(() => pasteReview(id, data, () => ({ drafted: false })), /confirmed/);
  assert.throws(
    () =>
      pasteReview(id, data, () => {
        throw Error('Agent busy');
      }),
    /busy/,
  );
  assert.equal(get(id).reviews[0].revision, data.revision);
  const calls = [];
  const deliver = (target, text) => {
    calls.push([target, text]);
    return { drafted: true };
  };
  const updated = pasteReview(id, data, deliver);
  assert.equal(updated.reviews[0].status, 'pasted');
  assert.throws(() => pasteReview(id, data, deliver), /changed/);
  assert.deepEqual(calls, [[agent, ready.feedback]]);
});

test('Codex transcript selects one file, skips tool and malformed records and returns the last 100 turns', (t) => {
  const ws = fixture(t);
  const agent = { tool: 'codex', threadId: 'thread-001' };
  const dir = join(process.env.CODEX_HOME, 'sessions', '2026', '10', '01');
  mkdirSync(dir, { recursive: true });
  const turns = Array.from({ length: 111 }, (_, i) =>
    JSON.stringify({
      type: 'response_item',
      timestamp: i,
      payload: {
        role: 'assistant',
        type: 'message',
        content: [{ type: 'output_text', text: String(i) }],
      },
    }),
  );
  const log = [
    ...turns,
    'malformed',
    'null',
    '42',
    JSON.stringify({
      type: 'response_item',
      payload: { type: 'function_call', role: 'assistant', content: 'hidden' },
    }),
  ].join('\n');
  writeFileSync(join(dir, 'rollout-abc-thread-001.jsonl'), log);
  const result = transcript(ws, agent);
  assert.equal(result.length, 100);
  assert.equal(result[0].text, '11');
  assert.deepEqual(result.at(-1), { role: 'assistant', text: '110', at: 110 });
  writeFileSync(join(dir, 'thread-001.jsonl'), log);
  assert.throws(() => transcript(ws, agent), /unique/);
  assert.throws(() => transcript(ws, { ...agent, threadId: '../thread-001' }), /local transcript/);
});

test('Claude transcript excludes other sessions, sidechains, metadata and tool results', (t) => {
  const { id } = fixture(t);
  const agent = { id: 'fake', tool: 'claude', threadId: 'thread-002' };
  update(id, (w) => w.agents.push(agent));
  const dir = join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'sample');
  mkdirSync(dir, { recursive: true });
  const event = {
    type: 'user',
    sessionId: agent.threadId,
    timestamp: 99,
    message: { role: 'user', content: 'Hello' },
  };
  const records = [
    null,
    event,
    { ...event, sessionId: 'thread-003' },
    { ...event, isMeta: true },
    { ...event, isSidechain: true },
    {
      ...event,
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_result', text: 'hidden' },
          { type: 'text', text: 'Hi' },
        ],
      },
    },
  ];
  writeFileSync(join(dir, 'thread-002.jsonl'), records.map((r) => JSON.stringify(r)).join('\n'));
  const result = dispatch({ action: 'agent.transcript', id, data: { id: agent.id } });
  assert.deepEqual(
    result.map((row) => row.text),
    ['Hello', 'Hi'],
  );
  assert.throws(() => dispatch({ action: 'agent.transcript', id, data: { id: 'absent' } }), /Unknown/);
});
