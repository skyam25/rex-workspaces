import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../integrations/palette.mjs';

test('palette additions preserve unrelated edits, remove exactly and switch channels without duplication', () => {
  for (const base of ['', '-- original', '-- mode bindings\n']) {
    const stable = build(base, false, false);
    assert.equal(build(stable, false, false), stable);
    const next = build(stable, true, false);
    assert.equal(next, build(base, true, false));
    assert.equal(build(next + '-- later\n', false, true), base + '-- later\n');
    assert.throws(() => build(stable.replace('Launch Codex', 'Custom'), false, true), /edited/);
    assert.throws(() => build('require("rws")()', false, false), /Manual/);
  }
});

test('workspace shortcut is opt-in, survives updates and can be removed', () => {
  const plain = build('', true, false);
  const bound = build(plain, true, false, { shortcut: true });
  assert.match(bound, /rex.bind\("ctrl\+cmd\+j", "rws_workspace"\)/);
  assert.equal(build(bound, true, false), bound);
  assert.equal(build(bound, true, false, { shortcut: false }), plain);
  assert.equal(build(bound, true, true), '');
});
