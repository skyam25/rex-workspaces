// Only call after sources.local has checked the canonical path and produced
// this stamp. Check the opened file independently before reading any bytes.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname } from 'node:path';

const prose = new Set(['.md', '.markdown', '.txt', '.rst', '.mdx', '.adoc']);
const limit = 128 * 1024;
const stampOf = (s) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
export const digest = (s) => createHash('sha256').update(s).digest('hex');

export function readProse(path, stamp) {
  if (!prose.has(extname(path).toLowerCase())) return { reason: 'Unsupported format' };
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = fstatSync(fd, { bigint: true });
    if (!info.isFile() || stamp !== stampOf(info)) return { reason: 'File changed during check' };
    if (info.size > limit) return { reason: 'Over 128 KiB' };
    const bytes = Buffer.alloc(Number(info.size));
    let n = 0;
    while (n < bytes.length) {
      const read = readSync(fd, bytes, n, bytes.length - n, n);
      if (!read) return { reason: 'File changed during check' };
      n += read;
    }
    if (stamp !== stampOf(fstatSync(fd, { bigint: true }))) return { reason: 'File changed during check' };
    if (bytes.includes(0)) return { reason: 'Binary file' };
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text };
  } catch {
    return { reason: 'Unavailable or invalid UTF-8' };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Preserve line boundaries, punctuation, numbers, negations and link targets.
// A metadata-only change is still surfaced for unsupported files.
export function semanticStamp(path, stamp) {
  const { text } = readProse(path, stamp);
  if (text === undefined) return stamp;
  let clean = text.replace(/\r\n?/g, '\n');
  if (/\.(md|mdx|markdown)$/i.test(path)) {
    clean = clean.replace(/^ {0,3}#{1,6}[ \t]+/gm, '')
      .replace(/^ {0,3}[-*+][ \t]+/gm, '- ')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1');
  }
  return 'text:' + digest(clean.replace(/[ \t]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim());
}
