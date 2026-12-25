import test from 'node:test';
import assert from 'node:assert/strict';
import { webAddress, chromeEnv } from '../integrations/web.mjs';
import { build } from '../integrations/palette.mjs';

test('Chrome accepts web URLs and rejects commands, credentials and local file schemes', () => {
  assert.equal(webAddress('http://localhost:3000'), 'http://localhost:3000/');
  assert.equal(webAddress('https://example.org/a b'), 'https://example.org/a%20b');
  for (const value of ['file:///a', 'javascript:void(0)', '--help', 'http://a:b@host', undefined])
    assert.throws(() => webAddress(value), /HTTP/);
});

test('Chrome viewer cannot inherit an existing profile or bridge', () => {
  const env = chromeEnv({ CHROME_PANE_WS: 'bad', CHROME_PANE_SOCKET: 'bad',
    CHROME_PANE_TRANSPORT: 'ext', CHROME_PANE_USER_DATA_DIR: 'bad', REX_BLOCK: 'test' }, '/tmp/profile');
  assert.deepEqual(env, { REX_BLOCK: 'test', CHROME_PANE_STATE: '/tmp/profile/state',
    CHROME_PANE_USER_DATA_DIR: '/tmp/profile/profile', CHROME_PANE_TRANSPORT: 'cdp' });
});

test('optional WebKit module is removable and preserves manual setup', () => {
  const web = {rexweb: true, chrome: true, module: true};
  for (const base of ['-- base\n', 'require("rexweb").setup{}\n']) {
    const config = build(base, true, false, web);
    assert.equal(config.match(/\.setup\{/g).length, 1);
    assert.equal(build(config, true, false, web), config);
    assert.equal(build(config, false, true, web), base);
  }
});

test('dashboard uses every row for its own origin and restores the toolbar for other pages', async () => {
  const { dashboardViewer } = await import('../integrations/dashboard-view.mjs');
  class Stub {
    constructor() { this.screens = [{}]; this.mode = 'page'; }
    arrange() {}
    changed() {}
    onEvent() { this.painted = true; }
    drawBar() { this.bar = true; }
    w(text) { this.title = text; }
  }
  const address = 'http://127.0.0.1:9000/#token=secret';
  const pane = dashboardViewer(Stub, address, '/tmp/example', (data) => data);
  assert.throws(() => dashboardViewer(Stub, 'https://example.org', '/tmp/example'), /private/);
  pane.tab = { url: address };
  pane.arrange();
  pane.drawBar();
  assert.equal(pane.hosted, true);
  assert.equal(pane.bar, undefined);
  assert.match(pane.title, /Rex Workspaces/);
  assert.doesNotMatch(pane.title, /secret/);
  let ack = 0;
  pane.here = { box: { cols: 100, rows: 40 }, sid: 's', placeOf: (data) => data, ack: () => ack++ };
  pane.onEvent('Page.screencastFrame', { data: { c: 100, r: 31 } }, 's');
  assert.equal(ack, 1);
  assert.equal(pane.painted, undefined);
  pane.onEvent('Page.screencastFrame', { data: { c: 100, r: 40 } }, 's');
  assert.equal(pane.painted, true);
  pane.tab.url = 'http://127.0.0.1:9001/';
  pane.changed(pane.here);
  pane.drawBar();
  assert.equal(pane.hosted, false);
  assert.equal(pane.bar, true);
  pane.tab.url = 'http://127.0.0.1:9000/';
  pane.changed(pane.here);
  assert.equal(pane.hosted, true);
});

test('inline dashboard action is available without a WebKit overlay', () => {
  const config = build('', false, false, { chrome: true, inline: true });
  assert.match(config, /false, true, true\)\nend/);
  assert.doesNotMatch(config, /require\("rexweb"\)/);
});

test('only the inline dashboard locks wheel input to one axis', async () => {
  const { dashboardViewer } = await import('../integrations/dashboard-view.mjs');
  const wheel = [], forwarded = [];
  class Stub {
    onMouse(ev) { forwarded.push(ev.b); }
  }
  const url = 'http://127.0.0.1:9000/';
  const pane = dashboardViewer(Stub, url, '/tmp/example');
  const screen = {
    at: (x, y) => ({ x, y, inside: x >= 0 }),
    tell: (name, p) => {
      assert.equal(name, 'Input.dispatchMouseEvent');
      wheel.push([p.x, p.y, p.deltaX, p.deltaY]);
    },
  };
  Object.assign(pane, { mode: 'page', hosted: true, tab: { url }, screens: [screen], here: screen,
    term: { cellW: 10, cellH: 20 } });
  for (const b of [66, 65, 67, 64, 69, 0]) pane.onMouse({ b, x: 2, y: 3 });
  pane.pixelMouse = true;
  pane.onMouse({ b: 65, x: -1, y: 4 });
  pane.onMouse({ b: 65, x: 9, y: 4, release: true });
  pane.onMouse({ b: 65, x: 9, y: 4 });
  pane.tab.url = 'https://example.org/';
  pane.onMouse({ b: 67, x: 9, y: 4 });
  assert.deepEqual(wheel, [[15, 50, 0, 32], [15, 50, 0, -32], [15, 50, 32, 0], [9, 4, 0, 32]]);
  assert.deepEqual(forwarded, [0, 67]);
});

test('dashboard performance overrides are optional, bounded and passed through', async (t) => {
  const { dashboardViewer } = await import('../integrations/dashboard-view.mjs');
  class Stub { constructor(options) { this.options = options; } }
  const make = () => dashboardViewer(Stub, 'http://127.0.0.1:9000/', '/tmp/example').options;
  t.mock.property(process, 'env', {});
  assert.equal(make().fps, 60);
  assert.equal(make().rate, 14);
  process.env.RWS_DASHBOARD_FPS = '30';
  process.env.RWS_DASHBOARD_MBPS = '8';
  assert.equal(make().fps, 30);
  assert.equal(make().rate, 8);
  process.env.RWS_DASHBOARD_FPS = '0';
  assert.throws(make, /FPS/);
  process.env.RWS_DASHBOARD_FPS = '60';
  process.env.RWS_DASHBOARD_MBPS = 'Infinity';
  assert.throws(make, /MBPS/);
});
