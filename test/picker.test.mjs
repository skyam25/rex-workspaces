import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { picker } from '../core/folders.mjs';

function setup(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rws-picker-')));
  const old = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    rmSync(home, { recursive: true, force: true });
  });
  const project = join(home, 'Projects', 'hardware');
  for (const name of ['zsa', 'lily58-skyam', '.hidden'])
    mkdirSync(join(project, name), { recursive: true });
  writeFileSync(join(project, 'Read me.md'), 'Example');
  return { home, project };
}

test('folder picker puts the location above the contents and moves shortcuts out of the list', (t) => {
  const { home, project } = setup(t);
  const dir = picker(project);
  assert.equal(dir.title, 'Projects › hardware');
  assert.deepEqual(
    dir.rows.map((r) => r.title),
    ['Use this folder', '↑  Up to Projects', 'lily58-skyam', 'zsa', 'Go to folder…'],
  );
  assert.ok(dir.rows.every((r) => !r.subtitle));
  assert.equal(dir.rows[2].detail, '›');
  assert.deepEqual(
    dir.places.map((r) => r.id),
    ['manual', home, join(home, 'Projects')],
  );
  assert.equal(dir.places[0].subtitle, '~/Projects/hardware');
  assert.equal(picker(join(project, 'zsa')).rows[0].detail, 'No subfolders');
  assert.equal(picker().title, 'Home › Projects');
  assert.equal(picker('/').parent, null);
});

test('file picker keeps its navigation inside the workspace and uses distinct file and folder rows', (t) => {
  const { home, project } = setup(t);
  const base = picker('', project);
  assert.equal(base.title, 'hardware');
  assert.deepEqual(
    base.rows.map((r) => r.id),
    ['1', '2', '3', 'manual'],
  );
  assert.equal(base.rows[2].icon, 'document');
  assert.deepEqual(base.places, []);
  const child = picker(join(project, 'zsa'), project);
  assert.equal(child.rows[0].id, 'up');
  assert.equal(child.rows[1].detail, 'No files here');
  symlinkSync(home, join(project, 'outside'));
  assert.throws(() => picker(join(project, 'outside'), project), /inside/);
});

test('deep paths keep the header compact and expose the full path and unique jump targets', (t) => {
  const { project } = setup(t);
  const nested = join(project, 'devices', 'a really long directory name with spaces and 数字');
  mkdirSync(nested, { recursive: true });
  const dir = picker(nested);
  assert.ok([...dir.title].length <= 23);
  assert.ok(dir.title.endsWith('数字'));
  assert.equal(
    dir.places[0].subtitle,
    '~/Projects/hardware/devices/a really long directory name with spaces and 数字',
  );
  assert.equal(new Set(dir.places.map((r) => r.id)).size, dir.places.length);
  assert.ok(dir.places.some((r) => r.id === project));
});
