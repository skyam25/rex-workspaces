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
