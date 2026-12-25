import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { rexBin } from '../rex/adapter.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const app = join(homedir(), 'Applications/RexWeb.app');
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const viewerRoot = join(homedir(), '.local/share/rex-workspaces/chrome-pane/src');
const viewer = join(viewerRoot, 'chrome-pane.mjs');

export function browsers() {
  const installed = existsSync(chrome) && existsSync(viewer);
  return {
    rexweb: existsSync(join(app, 'Contents/MacOS/RexWeb')),
    chrome: installed,
    inline: installed && existsSync(join(viewerRoot, 'viewer.mjs')),
  };
}

export function webAddress(input) {
  const u = URL.parse(input);
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    throw Error('Enter an HTTP or HTTPS URL without embedded credentials.');
  return u.href;
}

async function lifetime(run) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const signals = ['SIGTERM', 'SIGHUP', 'SIGINT'];
  for (const s of signals) process.on(s, stop);
  try {
    await run(controller.signal);
  } finally {
    for (const s of signals) process.off(s, stop);
  }
}

// Register directly so the dashboard bearer URL never appears in process
// arguments, terminal scrollback, or a Rex block label.
export async function dashboardPane(url, label = 'dashboard') {
  const id = process.env.REX_BLOCK;
  // An in-terminal renderer stays in the correct split through tab switches,
  // moves and resizes. Avoid starting or focusing a separate WebKit window.
  if (id && label === 'dashboard' && browsers().inline)
    return chromePane(url, { dashboard: true });
  let session = process.env.REX_SESSION;
  if (id && !session) {
    const here = JSON.parse(execFileSync(rexBin(), ['--autostart=false', 'whoami', '--json'],
      { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }));
    if (here.block_id === id) session = here.session_id;
  }
  if (!id || !session) throw Error('Use --rexweb inside a fresh Rex pane on this Mac.');
  const dir = join(homedir(), '.rexweb');
  const config = join(dir, 'config.json');
  const port = existsSync(config) ? (JSON.parse(readFileSync(config)).port ?? 18802) : 18802;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid RexWeb port.');
  const post = async (route, data = {}) => {
    // RexWeb accepts native HTTP clients. Browser fetch requests are refused.
    const payload = JSON.stringify({ id, ...data });
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port, path: '/' + route, method: 'POST', agent: false,
        signal: AbortSignal.timeout(2500),
        headers: {
          'content-type': 'application/json', 'content-length': Buffer.byteLength(payload),
          'x-rexweb-token': readFileSync(join(dir, 'token'), 'utf8').trim(),
        },
      }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('error', reject);
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) throw Error('RexWeb returned HTTP ' + res.statusCode);
            resolve(JSON.parse(body));
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.end(payload);
    });
  };
  let fallback = false;
  await lifetime(async (signal) => {
    let seen = false;
    let hidden = 0;
    let registered = false;
    let failures = 0;
    try {
      while (!signal.aborted) {
        try {
          const info = registered ? await post('info') : await post('register', { session, url, focus: true });
          if (info.id !== id) throw Error('Unexpected RexWeb pane.');
          if (!registered) console.log('Opening ' + label + ' in Rex…');
          // Give the Mac client time to select this tab and position WebKit.
          // Once shown, ordinary tab switches should preserve the page.
          if (info.visible) seen = true;
          if (!seen && ++hidden >= 9 && browsers().chrome) {
            fallback = true;
            break;
          }
          registered = true;
          failures = 0;
        } catch {
          registered = false;
          if (++failures > 12) {
            if (!browsers().chrome) throw Error('Run rexweb doctor or open externally.');
            fallback = true;
            break;
          }
          if (failures === 1) execFileSync('/usr/bin/open', ['-g', app], {timeout: 5000});
        }
        await delay(seen && registered ? 2000 : 400, null, { signal }).catch(() => {});
      }
    } finally {
      await post('close').catch(() => {});
      if (signal.aborted) fallback = false;
    }
  });
  if (fallback) {
    console.log('Using isolated Chrome · Ctrl+L for address · Ctrl+Q to close');
    await chromePane(url || 'about:blank', { allowBlank: true });
  }
}

export function chromeEnv(base, dir) {
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !k.startsWith('CHROME_PANE_')));
  return { ...env, CHROME_PANE_STATE: join(dir, 'state'), CHROME_PANE_TRANSPORT: 'cdp',
    CHROME_PANE_USER_DATA_DIR: join(dir, 'profile') };
}

// One Chrome process and bridge per pane. Never fall through to discovery of
// the user's running browser, its extension, or a shared bridge.
export async function chromePane(input, { allowBlank = false, dashboard = false } = {}) {
  const url = allowBlank && input === 'about:blank' ? input : webAddress(input);
  if (!browsers()[dashboard ? 'inline' : 'chrome']) throw Error('Install Google Chrome and Chrome Pane on this Mac.');
  if (!process.stdout.isTTY) throw Error('Open Chrome in an interactive Rex pane.');
  await lifetime(async (signal) => {
    const dir = mkdtempSync('/private/tmp/rws-chrome-');
    const env = chromeEnv(process.env, dir);
    const profile = env.CHROME_PANE_USER_DATA_DIR;
    const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check',
      '--disable-sync', '--disable-background-networking', '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + profile, 'about:blank'],
      { env, stdio: 'ignore' });
    const ended = new Promise((resolve) => {
      browser.once('exit', resolve);
      browser.once('error', resolve);
    });
    let view;
    const stop = () => { view?.kill(); browser.kill(); };
    signal.addEventListener('abort', stop);
    try {
      for (let i = 0; !existsSync(join(profile, 'DevToolsActivePort')); i++) {
        if (signal.aborted) return;
        if (i >= 150 || browser.exitCode !== null || !browser.pid)
          throw Error('The isolated Chrome instance could not start.');
        await delay(100);
      }
      // Keep private dashboard fragments out of the OS command line.
      const launcher = fileURLToPath(new URL('./chrome-view.mjs', import.meta.url));
      view = spawn(process.execPath, [launcher, viewer, dashboard ? 'dashboard' : 'browser'],
        { env, stdio: ['inherit', 'inherit', 'inherit', 'pipe'] });
      view.stdio[3].on('error', () => view.kill());
      view.stdio[3].end(url);
      const code = await new Promise((resolve, reject) => {
        view.once('exit', resolve);
        view.once('error', reject);
        ended.then(() => view.kill());
      });
      if (code !== 0 && !signal.aborted) throw Error('Chrome Pane exited unexpectedly.');
    } finally {
      signal.removeEventListener('abort', stop);
      stop();
      const timer = setTimeout(() => browser.kill('SIGKILL'), 4000);
      await ended;
      clearTimeout(timer);
      rmSync(dir, {recursive: true, force: true, maxRetries: 4});
    }
  });
}

if (import.meta.main) {
  try {
    const input = process.argv[2];
    await dashboardPane(input ? webAddress(input) : '', 'browser');
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
