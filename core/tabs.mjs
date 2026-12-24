import { emitKeypressEvents } from 'node:readline';
import { snapshot } from '../rex/tabs.mjs';
import { fit } from './panel.mjs';

export function lines(hosts, width, color) {
  const rows = [];
  const put = (s, tint) => {
    const text = fit(s, width);
    rows.push(color ? '\x1b[38;5;' + tint + 'm' + text + '\x1b[0m' : text);
  };
  for (const h of hosts) {
    const suffix = h.unavailable
      ? 'Unavailable'
      : h.skipped
        ? 'Partial'
        : !h.folders.length
          ? 'No tabs'
          : '';
    put(h.name + (suffix ? '  ·  ' + suffix : ''), suffix ? 245 : 115);
    for (const f of h.folders) {
      let path = f.name;
      // Keep the folder name in view in a narrow split.
      if (fit(path, width - 2) !== path) {
        path =
          '…' +
          Array.from(fit(Array.from(path).reverse().join(''), width - 4))
            .reverse()
            .join('')
            .replace(/^…/, '');
      }
      put('  ' + path, 111);
      for (const p of f.panes) {
        const status = [p.state, p.reported && 'reported path'].filter(Boolean).join(' · ');
        put(
          '    ' +
            p.program +
            (status ? '  ' + status : '') +
            '  ·  ' +
            (p.title || [p.session, p.position].filter(Boolean).join('  ')),
          ['blocked', 'error'].includes(p.state) ? 215 : 253,
        );
      }
    }
  }
  return rows;
}

export async function monitor() {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) return lines(await snapshot(), 4096, false).join('\n');
  const wasRaw = stdin.isRaw;
  const controller = new AbortController();
  const { signal } = controller;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
  const { promise, resolve: finish } = Promise.withResolvers();
  let hosts = [],
    offset = 0,
    busy = false,
    timer,
    pasting = false,
    message = '';
  function draw() {
    const width = (stdout.columns || 80) - 1,
      height = stdout.rows || 24;
    const rows = lines(hosts, width, !process.env.NO_COLOR);
    const page = Math.max(1, height - 2);
    offset = Math.max(0, Math.min(offset, rows.length - page));
    const title = message || 'Folders  ·  ' + (busy ? 'Refreshing…' : '⇧⌘P  Tabs by folder');
    const screen = [fit(title, width), ...rows.slice(offset, offset + page)];
    while (screen.length < height - 1) screen.push('');
    screen.push(fit('↑↓ Scroll   r Refresh   q Quit', width));
    stdout.write(
      '\x1b[H' +
        screen
          .slice(0, height)
          .map((s) => s + '\x1b[K')
          .join('\r\n') +
        '\x1b[J',
    );
  }
  async function refresh(retry = false) {
    if (busy || signal.aborted) return;
    clearTimeout(timer);
    busy = true;
    message = '';
    draw();
    try {
      const skip = new Set(retry ? [] : hosts.filter((h) => h.unavailable).map((h) => h.name));
      hosts = await snapshot({ signal, skip });
    } catch {
      hosts = [];
      message = 'Rex unavailable · r Retry';
    }
    if (signal.aborted) return;
    busy = false;
    draw();
    timer = setTimeout(refresh, 15000);
  }
  function keypress(ch, key) {
    if (!key) return;
    if (key.name === 'paste-start') pasting = true;
    if (key.name === 'paste-end') pasting = false;
    if (pasting) return;
    if (key.name === 'escape' || ch === 'q' || (key.ctrl && ['c', 'd', 'z'].includes(key.name)))
      return finish();
    if (ch === 'r') return void refresh(true);
    if (key.name === 'up' || ch === 'k') offset--;
    if (key.name === 'down' || ch === 'j') offset++;
    draw();
  }
  try {
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdout.write('\x1b[?1049h\x1b[?25l\x1b[?2004h');
    for (const s of signals) process.once(s, finish);
    stdin.once('end', finish);
    stdin.on('keypress', keypress);
    stdout.on('resize', draw);
    void refresh();
    await promise;
  } finally {
    controller.abort();
    clearTimeout(timer);
    for (const s of signals) process.off(s, finish);
    stdin.off('end', finish);
    stdin.off('keypress', keypress);
    stdout.off('resize', draw);
    stdin.pause();
    stdout.write('\x1b[0m\x1b[?2004l\x1b[?25h\x1b[?1049l');
    stdin.setRawMode(wasRaw);
  }
}
