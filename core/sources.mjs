import { createHash, randomBytes } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { semanticStamp } from './reading.mjs';

function line(input, name, limit = 500) {
  if (typeof input !== 'string' || !input.trim() || input.length > limit || /[\x00-\x1f\x7f]/.test(input))
    throw Error('Enter a single line for ' + name + ' (up to ' + limit + ' characters)');
  return input.trim();
}

// Registered roots are canonical. A folder replaced by a symlink must not grant access
// to its destination. A disconnected secondary root need not affect any other roots.
export function local(ws, input) {
  const path = realpathSync(resolve(ws.folder, input));
  const inside = [ws.folder, ...(ws.folders ?? [])].some((root) => {
    const rel = relative(root, path);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return false;
    return realpathSync(root) === root;
  });
  if (!inside) throw Error('Choose a file inside a workspace folder');
  const stat = statSync(path, { bigint: true });
  if (!stat.isFile()) throw Error('Choose a regular file');
  // Return the file identity for bounded readers to check after opening.
  return { path, stamp: [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') };
}

function identify(ws, input) {
  const path = line(input, 'source path or URL', 8192);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(path)) {
    const file = local(ws, input);
    return { path: file.path, stamp: semanticStamp(file.path, file.stamp) };
  }
  if (!/^https?:\/\//i.test(path)) throw Error('Use an HTTP(S) URL or local file');
  const url = new URL(path);
  if (url.username || url.password) throw Error('Use a URL without credentials');
  return { path: url.href, stamp: null };
}

function observe(ws, item) {
  if (/^https?:\/\//.test(item.path)) return { stamp: null, raw: null };
  try {
    const file = local(ws, item.path);
    // A redirect at the stored canonical path is not the original tracked file.
    if (file.path === item.path) {
      const saved = ws._memory?.[item.id];
      return { stamp: saved?.raw === file.stamp ? saved.stamp : semanticStamp(file.path, file.stamp), raw: file.stamp };
    }
  } catch {
    // Missing, inaccessible and out-of-scope paths all fail closed.
  }
  return { stamp: 'missing', raw: 'missing' };
}

// A derivative remembers what it was checked against independently of the
// parent's own review. Acknowledging one presentation cannot clear another.
export function dependency(parent, stamp) {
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

// Observe each input once per view, even if many outputs reference it.
function reader(ws) {
  const byId = new Map((ws.sources ?? []).map((s) => [s.id, s]));
  const cache = new Map();
  const read = (item) => {
    if (!cache.has(item.id)) cache.set(item.id, observe(ws, item));
    return cache.get(item.id);
  };
  return (item) => {
    const { stamp, raw } = read(item);
    const changedInputs = [];
    let missing = stamp === 'missing';
    const check = (id, prior) => {
      const parent = byId.get(id);
      const current = parent && read(parent);
      if (!current || current.stamp === 'missing') {
        missing = true;
        changedInputs.push(id);
        return 'missing';
      }
      const next = dependency(parent, current.stamp);
      // Pre-digest records match an unchanged file until the first review.
      if (prior !== next && prior !== dependency(parent, current.raw)) changedInputs.push(id);
      return next;
    };
    const upstream = item.relation === 'derived' ? check(item.from, item.upstream) : null;
    const inputs = (item.inputs ?? []).map((edge) => ({
      ...edge, upstream: check(edge.id, edge.upstream),
    }));
    const inferred = (item.inferred ?? []).map(({ id, upstream }) => ({ id, upstream: check(id, upstream) }));
    const version = versionOf(item, stamp, [upstream, inputs, inferred]);
    return { stamp, raw, upstream, inputs, inferred, version, changedInputs, missing };
  };
}

export function sourceList(ws) {
  const sources = ws.sources ?? [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  const inspect = reader(ws);
  return sources.map((item) => {
    const state = inspect(item);
    const { stamp, raw, version } = state;
    let freshness = stamp === item.baseline || raw === item.baseline ? 'unchanged' : 'changed';
    if (stamp === null) freshness = 'unverified';
    if (stamp === 'missing') freshness = 'missing';
    const changedInputs = item.delivered ? [] : state.changedInputs;
    const inputs = state.inputs.map(({ id, section }) => ({
      id, title: byId.get(id)?.title ?? id, section,
    }));
    const references = state.inferred.map(({ id }) => ({ id, title: byId.get(id)?.title ?? id }));
    const reviewInputs = references.filter(({ id }) => changedInputs.includes(id));
    const { inferred, ...source } = item;
    return { ...source, inputs, references, reviewInputs, freshness, affected: !!changedInputs.length, changedInputs, version };
  });
}

function checkLink(sources, item, from) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const parent = byId.get(from);
  if (!parent) throw Error('Unknown source');
  const seen = new Set();
  const pending = [from];
  while (pending.length) {
    const id = pending.pop();
    if (id === item.id) throw Error('A source relationship cannot form a cycle');
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (node?.from) pending.push(node.from);
    for (const input of node?.inputs ?? []) pending.push(input.id);
  }
  return parent;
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
    const parent = checkLink(sources, item, from);
    if (item.delivered) throw Error('Reopen this delivered source before changing its inputs');
    if (item.from) throw Error('This source already has a relationship');
    if (item.inputs?.some((s) => s.id === from)) throw Error('This source is already an input');
    // Linking to a parked or superseded parent calls for a check too.
    if (relation === 'derived')
      item.upstream = dependency({ id: parent.id }, observe(ws, parent).stamp);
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

export function linkInput(ws, { id, from, unlink = false, section }) {
  if (ws.archived) throw Error('Restore this workspace first');
  if (typeof unlink !== 'boolean') throw Error('Unlink must be a boolean');
  const item = ws.sources?.find((s) => s.id === id);
  if (!item) throw Error('Unknown source');
  if (item.delivered) throw Error('Reopen this delivered source before changing its inputs');
  if (item.from === from) throw Error('This is the primary relationship');
  const existing = item.inputs?.find((edge) => edge.id === from);
  if (unlink) {
    if (!existing) throw Error('Unknown input');
    item.inputs = item.inputs.filter((edge) => edge.id !== from);
    return item;
  }
  const parent = checkLink(ws.sources, item, from);
  const label = section === undefined || section === '' ? '' : line(section, 'section');
  if (existing) {
    // Relabeling or seeing a link again must not acknowledge a change.
    if (section !== undefined) existing.section = label;
  } else {
    const upstream = dependency({ id: parent.id }, observe(ws, parent).stamp);
    (item.inputs ??= []).push({ id: from, section: label, upstream });
  }
  return item;
}

export function markDelivered(ws, id, delivered) {
  if (ws.archived) throw Error('Restore this workspace first');
  if (typeof delivered !== 'boolean') throw Error('Delivered must be a boolean');
  const item = ws.sources?.find((s) => s.id === id);
  if (!item) throw Error('Unknown source');
  // Keep every reference at the last reviewed version. Reopening restores drift.
  item.delivered = delivered;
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
  if (item.delivered) throw Error('Reopen this delivered source before reviewing');
  const state = reader(ws)(item);
  if (expectedVersion !== undefined && expectedVersion !== state.version)
    throw Error('Source changed. Refresh before acknowledging it.');
  if (state.missing)
    throw Error('Restore the missing source before acknowledging it');
  item.baseline = state.stamp;
  if (state.upstream) item.upstream = state.upstream;
  if (item.inputs) item.inputs = state.inputs;
  if (item.inferred) item.inferred = state.inferred;
  item.reviewedAt = Date.now();
  return item;
}
