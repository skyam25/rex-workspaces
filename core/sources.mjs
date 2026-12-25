import { createHash, randomBytes } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';

function line(input, name, limit = 500) {
  if (typeof input !== 'string' || !input.trim() || input.length > limit || /[\x00-\x1f\x7f]/.test(input))
    throw Error('Enter a single line for ' + name + ' (up to ' + limit + ' characters)');
  return input.trim();
}

// Registered roots are canonical. A folder replaced by a symlink must not grant access
// to its destination. A disconnected secondary root need not affect any other roots.
function local(ws, input) {
  const path = realpathSync(resolve(ws.folder, input));
  const inside = [ws.folder, ...(ws.folders ?? [])].some((root) => {
    const rel = relative(root, path);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return false;
    return realpathSync(root) === root;
  });
  if (!inside) throw Error('Choose a file inside a workspace folder');
  const stat = statSync(path, { bigint: true });
  if (!stat.isFile()) throw Error('Choose a regular file');
  // No reads of document bodies, including large datasets. A change is a review
  // signal only and cannot by itself establish which document supersedes another.
  return { path, stamp: [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') };
}

function identify(ws, input) {
  const path = line(input, 'source path or URL', 8192);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(path)) return local(ws, input);
  if (!/^https?:\/\//i.test(path)) throw Error('Use an HTTP(S) URL or local file');
  const url = new URL(path);
  if (url.username || url.password) throw Error('Use a URL without credentials');
  return { path: url.href, stamp: null };
}

function observe(ws, item) {
  if (/^https?:\/\//.test(item.path)) return null;
  try {
    const file = local(ws, item.path);
    // A redirect at the stored canonical path is not the original tracked file.
    if (file.path === item.path) return file.stamp;
  } catch {
    // Missing, inaccessible and out-of-scope paths all fail closed.
  }
  return 'missing';
}

// A derivative remembers what it was checked against independently of the
// parent's own review. Acknowledging one presentation cannot clear another.
function dependency(parent, stamp) {
  const state = [parent.id, stamp, parent.supersededBy ?? null];
  // Preserve the original stamp format for active sources.
  if (parent.parked) state.push('parked');
  return JSON.stringify(state);
}

function versionOf(item, stamp, upstream) {
  return createHash('sha256')
    .update(JSON.stringify([item, stamp, upstream]))
    .digest('hex');
}

export function sourceList(ws) {
  const sources = ws.sources ?? [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  const stamps = new Map(sources.map((s) => [s.id, observe(ws, s)]));
  return sources.map((item) => {
    const stamp = stamps.get(item.id);
    const parent = item.relation === 'derived' && byId.get(item.from);
    const upstream = parent ? dependency(parent, stamps.get(parent.id)) : null;
    let freshness = stamp === item.baseline ? 'unchanged' : 'changed';
    if (stamp === null) freshness = 'unverified';
    if (stamp === 'missing') freshness = 'missing';
    const affected =
      item.relation === 'derived' &&
      (!parent || stamps.get(parent.id) === 'missing' || item.upstream !== upstream);
    return { ...item, freshness, affected, version: versionOf(item, stamp, upstream) };
  });
}

export function track(ws, input) {
  if (ws.archived) throw Error('Restore this workspace first');
  const { path, stamp } = identify(ws, input.path);
  const sources = ws.sources ?? [];
  const existing = sources.find((s) => s.path === path);
  const from = input.from || null;
  const relation = input.relation || (from ? 'related' : null);
  if (relation && (!from || !['derived', 'supersedes', 'related'].includes(relation)))
    throw Error('Choose a source and a valid relation');
  if (existing && (!from || (existing.from === from && existing.relation === relation)))
    return existing;
  const item = existing ?? {
    id: 's' + randomBytes(8).toString('hex'),
    path,
    title: line(input.title || (stamp ? basename(path) : new URL(path).hostname), 'source title'),
    kind: line(input.kind || (stamp ? 'file' : 'link'), 'source kind', 80),
    scope: input.scope ? line(input.scope, 'scope') : '',
    createdAt: Date.now(),
    status: 'current',
    baseline: stamp,
  };
  if (from) {
    const byId = new Map(sources.map((s) => [s.id, s]));
    const parent = byId.get(from);
    if (!parent) throw Error('Unknown source');
    const seen = new Set([item.id]);
    for (let next = parent; next; next = byId.get(next.from)) {
      if (seen.has(next.id)) throw Error('A source relationship cannot form a cycle');
      seen.add(next.id);
    }
    if (item.from) throw Error('This source already has a relationship');
    // Linking to a parked or superseded parent calls for a check too.
    if (relation === 'derived') item.upstream = dependency({ id: parent.id }, observe(ws, parent));
    if (relation === 'supersedes') {
      if (parent.supersededBy) throw Error('That source has already been superseded');
      parent.status = 'superseded';
      parent.supersededBy = item.id;
    }
  }
  item.from = from;
  item.relation = relation;
  if (!existing) (ws.sources ??= []).push(item);
  return item;
}

export function setParked(ws, id, parked) {
  if (ws.archived) throw Error('Restore this workspace first');
  if (typeof parked !== 'boolean') throw Error('Parked must be a boolean');
  const item = ws.sources?.find((s) => s.id === id);
  if (!item) throw Error('Unknown source');
  item.parked = parked;
  return item;
}

export function acknowledge(ws, id, expectedVersion) {
  if (ws.archived) throw Error('Restore this workspace first');
  const item = ws.sources?.find((s) => s.id === id);
  if (!item) throw Error('Unknown source');
  const stamp = observe(ws, item);
  const parent = item.relation === 'derived' && ws.sources.find((s) => s.id === item.from);
  const origin = parent && observe(ws, parent);
  const upstream = parent ? dependency(parent, origin) : null;
  if (expectedVersion !== undefined && expectedVersion !== versionOf(item, stamp, upstream))
    throw Error('Source changed. Refresh before acknowledging it.');
  if (stamp === 'missing' || origin === 'missing' || (item.relation === 'derived' && !parent))
    throw Error('Restore the missing source before acknowledging it');
  item.baseline = stamp;
  if (parent) item.upstream = upstream;
  item.reviewedAt = Date.now();
  return item;
}
