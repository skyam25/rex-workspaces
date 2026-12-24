// Called by the palette on the Mac. Keep private titles off the command line.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { home } from '../core/store.mjs';
import { folder } from './tabs.mjs';

function clean(text) {
  return stripVTControlCharacters(text || '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim();
}

function shorten(text, length, tail = false) {
  const chars = Array.from(text);
  if (chars.length <= length) return text;
  return tail ? '…' + chars.slice(1 - length).join('') : chars.slice(0, length - 1).join('') + '…';
}

export function labelFor(tab, original) {
  const paths = [
    ...new Set(
      tab.panes
        .filter((p) => p.cwd)
        .map((p) => clean(folder(p.cwd, p.home)))
        .filter(Boolean),
    ),
  ];
  if (!paths.length) return null;
  const first = tab.panes.find((p) => p.cwd);
  const name = clean(original || first.title || first.program);
  const prefix = paths
    .map((path) => shorten(path, Math.max(16, Math.floor(76 / paths.length)), true))
    .join(' + ');
  return shorten([shorten(prefix, 84), name].filter(Boolean).join('  ·  '), 128);
}

export function plan({ mode, tabs }, directory = join(home(), 'sidebar')) {
  if (!['show', 'restore'].includes(mode)) throw Error('Unknown folder action.');
  const changes = [];
  for (const tab of tabs) {
    const match = /^window:([a-f0-9-]{36})$/i.exec(tab.id);
    if (!match || typeof tab.label !== 'string') throw Error('Invalid Rex tab.');
    const file = join(directory, match[1] + '.json');
    let saved;
    try {
      saved = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    // Never undo a user's later rename. Empty labels restore Rex's dynamic titles.
    const managed = saved && saved.applied === tab.label;
    const original = managed
      ? saved.original
      : tab.label === 'Window ' + tab.id.slice(-8)
        ? ''
        : tab.label;
    if (mode === 'restore' && !managed) continue;
    const label = mode === 'restore' ? original : labelFor(tab, original);
    if (!label && mode === 'show') continue;
    if (label === tab.label) continue;
    if (mode === 'show') {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const temp = file + '.' + randomUUID();
      writeFileSync(temp, JSON.stringify({ original, applied: label }), {
        flag: 'wx',
        mode: 0o600,
      });
      renameSync(temp, file);
    }
    changes.push({ id: tab.id, expected: tab.label, label });
  }
  return changes;
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(plan(JSON.parse(readFileSync(0, 'utf8')))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
