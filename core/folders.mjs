import { readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function directory(value) {
  if (value === '~' || value?.startsWith('~/')) value = join(homedir(), value.slice(1));
  if (!isAbsolute(value)) throw Error('Use an absolute folder path or ~/…');
  const folder = realpathSync(value);
  if (!statSync(folder).isDirectory()) throw Error('Choose a folder.');
  return folder;
}

// Supplying a workspace root switches the picker to project files only.
export function browse(value, root) {
  const home = homedir();
  let projects;
  try {
    projects = directory(join(home, 'Projects'));
  } catch {
    projects = home;
  }
  const base = root && directory(root);
  const path = directory(value || base || projects);
  if (base) {
    const rel = relative(base, path);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel))
      throw Error('Stay inside the project folder.');
  }
  const entries = readdirSync(path, { withFileTypes: true })
    .filter(
      (e) =>
        !e.name.startsWith('.') &&
        !/[\x00-\x1f\x7f]/.test(e.name) &&
        (e.isDirectory() || (base && e.isFile())),
    )
    .map((e) => ({ name: e.name, folder: e.isDirectory() }))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
  const parent = path === base || dirname(path) === path ? null : dirname(path);
  return {
    path,
    name: basename(path) || '/',
    parent,
    home,
    projects,
    entries: entries.slice(0, 1500),
    truncated: entries.length > 1500,
  };
}

// Keep the filter usable beside Rex's title chip. The full folder stays
// available in the Go to menu, even when the last component is long.
export function picker(value, root) {
  const dir = browse(value, root);
  const { path, parent, name, home, projects, entries } = dir;
  const label = (p) => (p === home ? 'Home' : basename(p) || '/');
  const shortPath = (p) =>
    p === home ? '~' : p.startsWith(home + sep) ? '~' + p.slice(home.length) : p;
  const current = path === home && !root ? 'Home' : name;
  let title = parent ? label(parent) + ' › ' + current : current;
  if ([...title].length > 23) title = '… › ' + current;
  if ([...title].length > 23)
    title = [...current].slice(0, 12).join('') + '…' + [...current].slice(-7).join('');
  const rows = [];
  if (!root) {
    rows.push({
      id: 'use',
      title: 'Use this folder',
      icon: 'folder',
      ...(!entries.length ? { detail: 'No subfolders' } : {}),
    });
  }
  if (parent) rows.push({ id: 'up', title: '↑  Up to ' + label(parent) });
  for (const [index, entry] of entries.entries()) {
    rows.push({
      id: String(index + 1),
      title: entry.name,
      ...(entry.folder ? { icon: 'folder', detail: '›' } : { icon: 'document' }),
    });
  }
  const more = dir.truncated ? 'First 1,500 shown' : undefined;
  const places = [];
  if (root) {
    rows.push({
      id: 'manual',
      title: 'Enter file path…',
      icon: 'link',
      detail: more ?? (!entries.length ? 'No files here' : undefined),
    });
  } else {
    rows.push({ id: 'go', title: 'Go to folder…', icon: 'link', detail: more });
    places.push({ id: 'manual', title: 'Enter folder path…', subtitle: shortPath(path), icon: 'link' });
    // Keep shortcuts off the main list. Never repeat a destination here.
    const seen = new Set([path]);
    for (let target of [home, projects, parent]) {
      while (target && !seen.has(target)) {
        seen.add(target);
        places.push({ id: target, title: label(target), subtitle: shortPath(target), icon: 'folder' });
        if (target === home || target === projects || target === '/') break;
        target = dirname(target);
      }
    }
  }
  return { ...dir, title, rows, places };
}
