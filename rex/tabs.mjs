// One short-lived Rex CLI connection per host, independent of workspace registration.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify, stripVTControlCharacters } from 'node:util';
import { rexBin } from './adapter.mjs';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('./tabs.lua', import.meta.url));
const clean = (s) =>
  stripVTControlCharacters(String(s ?? ''))
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim();
const array = (v) => (Array.isArray(v) ? v : []); // Lua encodes empty tables as {}.
const labelOK = (s) => typeof s === 'string' && /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(s);

async function query(host, args, signal) {
  if (host && !labelOK(host)) throw Error('Invalid Rex host label.');
  const { stdout } = await exec(
    rexBin(),
    [
      '--autostart=false',
      '--timeout',
      '4s',
      ...(host ? ['-S', host] : []),
      'do',
      script,
      '--args',
      JSON.stringify(args),
      '--json',
    ],
    { timeout: 5200, maxBuffer: 4 * 1024 * 1024, signal },
  );
  return JSON.parse(stdout);
}

export function folder(path, home) {
  if (!path) return 'Folder unavailable';
  const root = home?.replace(/[\\/]+$/, '');
  if (root && (path === root || path.startsWith(root + '/') || path.startsWith(root + '\\')))
    return '~' + path.slice(root.length);
  return path;
}

export function group(host, data) {
  const folders = new Map();
  for (const p of array(data.panes)) {
    if (p.label === 'RWS folders' && p.program === 'node') continue;
    const other = p.hostId && p.hostId !== data.hostId;
    const key = JSON.stringify([p.hostId, p.cwd]);
    if (!folders.has(key))
      folders.set(key, {
        path: p.cwd || null,
        name: (other ? clean(p.hostId) + ' · ' : '') + clean(folder(p.cwd, p.home)),
        panes: [],
      });
    const custom = !/^Window [\da-f]{8}$/i.test(p.tab) && p.tab;
    const program = clean(p.program || p.label || 'Pane');
    const names = [p.title, p.label !== 'shell' && p.label, custom]
      .filter(Boolean)
      .map(clean)
      .filter((name) => name !== program);
    const title = [...new Set(names)].join(' · ');
    folders.get(key).panes.push({
      program,
      title,
      session: clean(p.session),
      position: [p.tabIndex, p.paneIndex].filter(Boolean).join('.'),
      state: clean(p.state),
      reported: Boolean(p.reported),
      target: {
        host,
        hostId: data.hostId,
        instance: data.instance,
        sessionId: p.sessionId,
        windowId: p.windowId,
        blockId: p.blockId,
      },
    });
  }
  return {
    name: host || 'This Mac',
    skipped: data.skipped || 0,
    folders: [...folders.values()].sort(
      (a, b) => Number(!a.path) - Number(!b.path) || a.name.localeCompare(b.name),
    ),
  };
}

export async function snapshot({ signal, read = query, skip = new Set() } = {}) {
  const local = await read('', { localList: true }, signal);
  const labels = [...new Set(array(local.servers))];
  const hosts = [group('', local)];
  // Keep a slow or disconnected SSH host from blocking the rest of the list.
  let next = 0;
  async function worker() {
    while (next < labels.length && !signal?.aborted) {
      const i = next++,
        name = labels[i];
      if (!skip.has(name)) {
        try {
          hosts[i + 1] = group(name, await read(name, {}, signal));
          continue;
        } catch {
          /* Keep the host visible with no stale rows. */
        }
      }
      hosts[i + 1] = { name: clean(name), unavailable: true, folders: [] };
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, labels.length) }, worker));
  signal?.throwIfAborted();
  return hosts;
}

export function pickerRows(hosts) {
  const rows = [],
    targets = [];
  for (const h of hosts) {
    for (const f of h.folders)
      for (const p of f.panes) {
        const id = String(targets.push(p.target));
        rows.push({
          id,
          title: h.name + '  ·  ' + f.name,
          subtitle: [p.program, p.title, [p.session, p.position].filter(Boolean).join('  ')]
            .filter(Boolean)
            .join('  ·  '),
          detail: [p.reported && 'Reported', p.state].filter(Boolean).join(' · '),
          icon: 'terminal',
        });
      }
  }
  const issues = hosts.filter((h) => h.unavailable || h.skipped).map((h) => h.name);
  rows.push({
    id: 'refresh',
    title: 'Refresh folders',
    subtitle: issues.length
      ? 'Unavailable or incomplete · ' + issues.join(', ')
      : 'Check all hosts again',
  });
  return { rows, targets };
}

export async function focus(target) {
  const { host, hostId, instance, sessionId, windowId, blockId } = target;
  if (![hostId, instance, sessionId, windowId, blockId].every((x) => typeof x === 'string' && x))
    throw Error('Incomplete tab selection.');
  try {
    return await query(host, { hostId, instance, sessionId, windowId, blockId });
  } catch {
    throw Error('Cannot reach that pane. Refresh the tab list and try again.');
  }
}
