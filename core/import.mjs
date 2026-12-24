// Read HWS files directly. Calling 'hws list' would run a real pruning pass.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { home, initialize, readFile, statuses } from './store.mjs';

const source = (root) =>
  resolve(root || process.env.HWS_HOME || join(homedir(), '.local/state/herdr-workspaces'));
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);
const inside = (dir, path) => {
  const rel = relative(dir, path);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
};

function checkedFile(path, roots) {
  if (!roots.some((root) => inside(root, realpathSync(path)))) throw new Error('Outside source folders');
  return readFile(path, 8 * 1024 * 1024).toString('utf8');
}

function destination() {
  // A not-yet-created state directory can have a symlinked ancestor.
  let parent = home();
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  return resolve(realpathSync(parent), relative(parent, home()));
}

function json(root, path, fallback) {
  if (!existsSync(path) && fallback !== undefined) return fallback;
  return JSON.parse(checkedFile(path, [root]));
}

function manifest(root, id) {
  if (!validId(id)) throw new Error('Invalid Herdr workspace ID');
  const ws = json(root, join(root, 'workspaces', id, 'workspace.json'));
  if (
    ws.id !== id ||
    ws.version !== 1 ||
    typeof ws.name !== 'string' ||
    typeof ws.folder !== 'string' ||
    !isAbsolute(ws.folder)
  )
    throw new Error('Unsupported Herdr workspace ' + id);
  return ws;
}

export function preview(root) {
  const base = source(root);
  if (!existsSync(join(base, 'workspaces'))) return [];
  const dir = realpathSync(base);
  return readdirSync(join(dir, 'workspaces'), { withFileTypes: true })
    .filter(
      (item) =>
        item.isDirectory() &&
        validId(item.name) &&
        existsSync(join(dir, 'workspaces', item.name, 'workspace.json')),
    )
    .map((item) => {
      const ws = manifest(dir, item.name);
      return {
        id: ws.id,
        name: ws.name,
        folder: ws.folder,
        archived: !!ws.archived,
        kind: ws.kind,
        artifacts: ws.artifacts?.length ?? 0,
        hasBoard: !!ws.board,
        available: existsSync(ws.folder) && ws.kind !== 'throwaway',
      };
    });
}

function placeReader(old, settings, roots, warn) {
  const dir = old.home || old.folder;
  const slug =
    (old.storeName || old.name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';
  const own = dir === old.folder ? join(dir, '.herdr-workspace', slug + '-' + old.id.slice(-6)) : dir;
  return (role) => {
    if (old.id === 'standalone') return '';
    const override = old.places?.[role] ?? settings.places?.[role];
    if (override?.writer && override.writer !== 'hws') {
      warn('Skipped ' + role + ' managed by ' + override.writer);
      return '';
    }
    const path = typeof override === 'string' ? override : override?.path;
    let file = path
      ? resolve(dir, path.startsWith('~/') ? join(homedir(), path.slice(2)) : path)
      : join(own, role === 'current' ? 'CURRENT.md' : 'decisions');
    if (role === 'decisions' && !file.endsWith('.md')) file = join(file, 'decisions.md');
    if (!existsSync(file)) return '';
    try {
      return checkedFile(file, roots);
    } catch (error) {
      warn('Skipped ' + role + ' at ' + file + ' (' + error.message + ')');
      return '';
    }
  };
}

function decisions(text) {
  if (!text.trim()) return [];
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^## (D-\d+) · (\d{4}-\d{2}-\d{2}) · (.*)$/.exec(line);
    if (match) entries.push({ id: match[1], createdAt: Date.parse(match[2]), text: match[3] });
    else if (entries.length) entries.at(-1).text += '\n' + line;
  }
  return entries.map((item) => ({ ...item, text: item.text.trim() }));
}

function tasks(root, id) {
  const board = json(root, join(root, 'todos', id + '.json'), { items: [] });
  if (!Array.isArray(board.items)) throw new Error('Damaged Herdr task board ' + id);
  return board.items.map((card) => {
    if (!validId(card.id) || typeof card.title !== 'string')
      throw new Error('Damaged Herdr task ' + card.id);
    const replies = (card.replies ?? []).map((reply) =>
      typeof reply === 'string'
        ? reply
        : [reply.question, reply.answer, reply.text].filter(Boolean).join('\n'),
    );
    return {
      id: card.id,
      title: card.title,
      detail: [card.notes, card.note, card.report, ...replies].filter(Boolean).join('\n\n'),
      status: statuses.includes(card.column) ? card.column : 'todo',
      archived: !!card.archived,
      createdAt: card.createdAt,
      updatedAt: card.updatedAt,
    };
  });
}

// Every file in a known bundle gets its own independently reviewable output.
// Skip directory pointers to arbitrary project trees and bound each import.
function artifacts(old, roots, copy, warn) {
  let files = 0;
  let bytes = 0;
  function visit(item, path, depth = 0) {
    try {
      const info = lstatSync(path);
      if (info.isSymbolicLink() || !roots.some((dir) => inside(dir, realpathSync(path))))
        throw new Error('Symlink or outside the project and state folders');
      if (info.isDirectory()) {
        if (
          depth > 4 ||
          (depth === 0 && !['board', 'note', 'page', 'review', 'questions'].includes(item.type))
        )
          throw new Error('Unsupported directory');
        for (const name of readdirSync(path)) {
          if (name.startsWith('.')) continue;
          if (files >= 500) throw new Error('Import limit reached');
          visit(item, join(path, name), depth + 1);
        }
      } else {
        if (++files > 500 || bytes + info.size > 256 * 1024 * 1024)
          throw new Error('Import limit reached');
        const name = item.title || basename(item.path);
        const output = copy({ path, title: depth ? name + ' · ' + relative(item.path, path) : name });
        output.herdrId = item.id;
        output.status = item.status || 'current';
        output.createdAt = item.createdAt ?? output.createdAt;
        bytes += output.size;
      }
    } catch (error) {
      if (['ENOSPC', 'EDQUOT', 'EIO', 'EROFS'].includes(error.code)) throw error;
      warn('Skipped artifact ' + item.id + ' (' + error.message + ')');
    }
  }
  for (const item of old.artifacts ?? []) {
    if (typeof item.path === 'string' && isAbsolute(item.path)) visit(item, item.path);
    else warn('Skipped link or relative artifact ' + item.id);
  }
}

export function migrate(id, root, replacement) {
  if (!validId(id)) throw new Error('Invalid Herdr workspace ID');
  const base = realpathSync(source(root));
  const old = manifest(base, id);
  if (old.kind === 'throwaway') throw new Error('Keep the throwaway in Herdr before importing');
  const original = old.folder;
  if (replacement !== undefined) {
    if (typeof replacement !== 'string' || !isAbsolute(replacement))
      throw Error('Enter an absolute path for the project folder');
    old.folder = realpathSync(replacement);
    // Remap only paths rooted under the original project. Never treat the
    // entire home directory of the old standalone store as a project tree.
    if (old.kind !== 'standalone') {
      const moved = (path) =>
        typeof path === 'string' && isAbsolute(path) && inside(original, path)
          ? resolve(old.folder, relative(original, path))
          : path;
      old.home = moved(old.home);
      for (const item of old.artifacts ?? []) item.path = moved(item.path);
    }
  } else if (old.kind === 'standalone')
    throw Error('Select an existing project folder for standalone items with --folder PATH');
  if (inside(base, destination()) || inside(base, realpathSync(old.folder)))
    throw new Error('Choose a folder outside HWS state');
  const target =
    'w' +
    createHash('sha256')
      .update(JSON.stringify([base, id]))
      .digest('hex')
      .slice(0, 24);
  return initialize(target, old, (ws, copy) => {
    ws.archived = !!old.archived;
    ws.instructions = old.instructions ?? '';
    ws.source = { root: base, id, kind: old.kind, originalFolder: original };
    ws.importWarnings = [];
    const warn = (message) => ws.importWarnings.push(message);
    const roots = [join(base, 'workspaces', id), join(base, 'standalone'), ws.folder];
    if (old.home && existsSync(old.home)) roots.push(realpathSync(old.home));
    const read = placeReader(old, json(base, join(base, 'settings.json'), {}), roots, warn);
    ws.note = read('current');
    const log = read('decisions');
    ws.decisions = decisions(log);
    if (log.trim() && !ws.decisions.length && log.trim() !== '# Decisions') {
      ws.source.decisionLog = log;
      warn('Unrecognized decision format saved under source.decisionLog');
    }
    const cards = tasks(base, id);
    ws.tasks = cards.filter((card) => !card.archived);
    ws.source.archivedTasks = cards.filter((card) => card.archived);
    ws.source.sessions = (old.agents ?? []).map(({ session, tool, folder, firstSeen }) => ({
      session,
      tool,
      folder,
      firstSeen,
    }));
    artifacts(old, roots, copy, warn);
  });
}
