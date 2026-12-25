import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/rws', import.meta.url));

function setup(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rws-cli-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'Project folder');
  mkdirSync(project);
  const env = { HOME: root, RWS_HOME: join(root, 'state'), HWS_HOME: join(root, 'herdr') };
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: project,
      env,
      encoding: 'utf8',
      timeout: 5000,
    });
    if (result.error) throw result.error;
    return result;
  }
  function json(...args) {
    const { status, stdout, stderr } = run(...args, '--json');
    assert.equal(status, 0, args.join(' ') + '\n' + stderr);
    return JSON.parse(stdout);
  }
  function failure(...args) {
    const { status, stderr } = run(...args, '--json');
    assert.equal(status, 1);
    return JSON.parse(stderr).error;
  }
  return { env, json, run, project, failure };
}

test('manual decisions replace explicitly across sessions and cannot replace stale IDs', (t) => {
  const { json, project, failure } = setup(t);
  const { id } = json('new', 'Policy', '--folder', project);
  const first = json('decision', id, 'Keep interviews open', '--scope', 'Students');
  const next = json('decision', id, 'Close interviews', '--scope', 'Students', '--replaces', first.id);
  assert.equal(next.replaces, first.id);
  assert.match(failure('decision', id, 'Reopen', '--replaces', first.id), /current decision/);
  assert.deepEqual(json('context', id).decisions, [next]);
  assert.equal(json('search', id, 'Students', 'Superseded')[0].id, first.id);
  assert.equal(json('brief', id).text.includes(first.text), false);
});

test('CLI manages tasks, memory and archived workspaces through independent processes', (t) => {
  const { json, run, project, failure } = setup(t);
  assert.deepEqual(json('list'), []);
  const { id } = json('new', 'Night shift', '--folder', project);
  assert.equal(json('current').id, id);
  const task = json('task', '.', 'add', 'Review', 'draft', '--detail', 'Focus on navigation');
  assert.equal(task.title, 'Review draft');
  assert.equal(json('task', id, 'move', task.id, 'waiting').status, 'waiting');
  assert.equal(json('list')[0].waiting, 1);
  assert.equal(json('note', 'Night shift', 'Changes for tomorrow'), 'Changes for tomorrow');
  const decision = json('decision', id, 'Move menu');
  assert.equal(json('context', id).decisions[0].id, decision.id);
  assert.equal(json('search', id, 'navigation', 'draft')[0].id, task.id);
  const panel = run('panel', id);
  assert.equal(panel.status, 0);
  assert.match(panel.stdout, /Waiting 1/);
  assert.doesNotMatch(panel.stdout, /\x1b/);
  json('task', id, 'move', task.id, 'done');
  assert.equal(json('context', id).tasks.length, 0);
  assert.equal(json('task', id, 'list').length, 1);
  assert.equal(json('rename', id, 'Day shift').name, 'Day shift');
  assert.equal(json('archive', id).archived, true);
  assert.match(failure('current'), /workspace/i);
  assert.equal(json('restore', id).archived, false);
  assert.equal(json('note', '.'), 'Changes for tomorrow');
  json('new', 'Day shift');
  assert.match(failure('note', 'Day shift'), /unique|ambiguous/i);
});

test('CLI keeps project files untouched and saves review snapshots in state', (t) => {
  const { json, project, failure } = setup(t);
  const { id } = json('new', 'Demo');
  const file = join(project, 'draft.md');
  writeFileSync(file, '# Text');
  const artifact = json('artifact', id, 'add', 'draft.md');
  assert.equal(json('artifact', id, 'list')[0].id, artifact.id);
  json('review', id, 'draft.md');
  json('ask', id, 'Proceed?');
  json('sketch', id, 'Layout');
  writeFileSync(file, '# New');
  assert.equal(readFileSync(artifact.path, 'utf8'), '# Text');
  const reviews = json('current').reviews;
  assert.deepEqual(
    reviews.map((item) => item.type),
    ['review', 'ask', 'sketch'],
  );
  assert.equal(reviews[0].source, '# Text');
  assert.match(failure('artifact', id, 'add', '..'), /workspace/i);
  assert.equal(readFileSync(file, 'utf8'), '# New');
});

test('CLI previews an explicit HWS state directory and performs a repeatable one-time import', (t) => {
  const { json, project, env } = setup(t);
  const dir = join(env.HOME, 'separate', 'workspaces', 'sp1');
  const root = join(env.HOME, 'separate');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'workspace.json');
  const source = JSON.stringify({ version: 1, id: 'sp1', name: 'Imported', folder: project });
  writeFileSync(path, source);
  assert.deepEqual(json('import', '--preview'), []);
  assert.equal(json('import', '--preview', '--root', root)[0].id, 'sp1');
  assert.equal(existsSync(env.RWS_HOME), false);
  const { id } = json('import', 'sp1', '--root', root);
  json('note', id, 'Independent edit');
  assert.equal(json('import', 'sp1', '--root', root).note, 'Independent edit');
  assert.equal(json('list').length, 1);
  assert.equal(readFileSync(path, 'utf8'), source);
});

test('project links two roots, keeps evidence in place and separates a deck from its PRD', (t) => {
  const { json, failure, project, env } = setup(t);
  const { id } = json('new', 'Activation');
  const design = join(env.HOME, 'Design');
  mkdirSync(design);
  const deck = join(design, 'Launch slides.md');
  writeFileSync(deck, 'Slide 1');
  const spec = join(project, 'spec.md');
  writeFileSync(spec, 'Scope');
  const track = (...args) => json('source', id, 'track', ...args);
  assert.match(failure('source', id, 'track', deck), /inside/);
  assert.match(failure('launch', id, 'codex', '--folder', design), /attached/);
  assert.deepEqual(json('folder', id, 'attach', design), [project, design]);
  assert.deepEqual(json('folder', id, 'attach', design), [project, design]);
  const prd = track('spec.md', '--title', 'Launch PRD', '--scope', 'Eligibility');
  assert.equal(track(spec).id, prd.id);
  const slides = track(deck, '--relation', 'derived', '--from', prd.id);
  assert.equal(json('search', id, 'Eligibility')[0].id, prd.id);
  assert.equal(json('project', id).sources.length, 2);
  writeFileSync(spec, 'New scope');
  const sources = () => json('context', id).sources;
  assert.equal(sources()[1].affected, true);
  json('source', id, 'ack', prd.id);
  assert.equal(sources()[1].affected, true);
  json('source', id, 'ack', slides.id);
  assert.equal(sources()[1].affected, false);
  json('source', id, 'park', slides.id);
  assert.deepEqual(sources().map((s) => s.id), [prd.id]);
  assert.equal(json('search', id, 'slides')[0].id, slides.id);
  json('source', id, 'restore', slides.id);
  const next = track('https://example.org/scope', '--relation', 'supersedes', '--from', prd.id);
  assert.deepEqual(sources().map((s) => s.id), [slides.id, next.id]);
  assert.equal(sources()[0].affected, true);
  assert.equal(sources()[1].freshness, 'unverified');
  assert.deepEqual(json('folder', id, 'detach', design), [project]);
  assert.equal(json('source', id, 'list')[1].freshness, 'missing');
  assert.equal(readFileSync(deck, 'utf8'), 'Slide 1');
  assert.deepEqual(json('conversations', id), []);
  assert.match(failure('conversations', id, 'claude', 'not-member'), /Unknown conversation/);
  json('archive', id);
  assert.match(failure('folder', id, 'attach', design), /Restore/);
});
