import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { artifactPath, home, readFile, update } from './store.mjs';

const documentBytes = 256 * 1024;
const palette = ['#22352e', '#22664b', '#3968c2', '#c35339'];
const uid = () => randomUUID().slice(0, 12);

function text(value, label, max, required = false) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) {
    throw new Error(`${label} must be text up to ${max} characters.`);
  }
  if (required && !value.trim()) throw new Error(`Enter ${label.toLowerCase()}.`);
  return value;
}

// Pin comments to one immutable snapshot. Never consult the original file on save or send.
function snapshot(ws, request) {
  let file, path;
  if (request.artifactId) {
    file = artifactPath(ws, request.artifactId);
    path = file;
  } else {
    const input = text(request.path, 'File path', 4096, true);
    const folder = realpathSync(ws.folder);
    file = realpathSync(resolve(folder, input));
    path = relative(folder, file);
    if (path === '..' || path.startsWith('..' + sep))
      throw new Error('Choose a file inside the workspace.');
  }
  const bytes = readFile(file, documentBytes);
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Choose a UTF-8 text file.');
  }
  if (source.includes('\0')) throw new Error('Choose a UTF-8 text file.');
  source = source.replaceAll(/\r\n?/g, '\n');
  if (source.split('\n').length > 5000) throw new Error('Choose a document with up to 5,000 lines.');
  return { path, source };
}

export function start(ws, request) {
  const { type, agentId = null } = request;
  if (!['review', 'ask', 'sketch'].includes(type)) throw new Error('Unknown review type.');
  const doc = type === 'review' ? snapshot(ws, request) : {};
  const question = type === 'ask' ? text(request.question, 'Question', 8000, true).trim() : '';
  const title =
    text(request.title ?? '', 'Title', 300).trim() ||
    (doc.path
      ? basename(doc.path)
      : question
        ? question.split('\n')[0].slice(0, 72)
        : 'Untitled sketch');
  const now = Date.now();
  const item = {
    id: 'rev-' + uid(),
    type,
    title,
    ...doc,
    question,
    agentId,
    status: 'draft',
    revision: 0,
    notes: '',
    comments: [],
    strokes: [],
    createdAt: now,
    updatedAt: now,
  };
  update(ws.id, (draft) => {
    if (agentId !== null) {
      const agent = draft.agents.find((a) => a.id === agentId);
      if (!agent) throw new Error('The selected agent is no longer registered in this workspace.');
      const { id, tool, threadId, blockId, sessionId, pid } = agent;
      item.recipient = { id, tool, threadId, blockId, sessionId, pid };
    }
    draft.reviews.push(item);
  });
  return item;
}

function parseComments(comments, source) {
  if (!Array.isArray(comments) || comments.length > 150)
    throw new Error('Use up to 150 comments per review.');
  const lines = source.split('\n').length;
  const seen = new Set();
  return comments.map((c) => {
    if (!Number.isInteger(c?.line) || c.line < 1 || c.line > lines)
      throw new Error('Invalid comment line.');
    const id = c.id ?? uid();
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || seen.has(id))
      throw new Error('Invalid comment ID.');
    seen.add(id);
    return { id, line: c.line, text: text(c.text, 'Comment', 3000, true).trim() };
  });
}

function parseStrokes(strokes) {
  let count = 0;
  if (!Array.isArray(strokes) || strokes.length > 500)
    throw new Error('Use up to 500 strokes per sketch.');
  return strokes.map((s) => {
    if (!palette.includes(s?.color) || !Array.isArray(s.points) || !s.points.length)
      throw new Error('Invalid stroke.');
    const points = s.points.map((p) => {
      if (++count > 25000) throw new Error('Sketch full. Undo a stroke or start a second sketch.');
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some((v, i) => !Number.isInteger(v) || v < 0 || v > (i ? 600 : 960))
      )
        throw new Error('Invalid point.');
      return p;
    });
    return { color: s.color, points };
  });
}

// Only validated decimal coordinates and palette values enter the SVG.
function exportSketch(item) {
  const dir = join(home(), 'sketches');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = resolve(dir, randomUUID() + '.svg');
  const shapes = item.strokes.map(({ color, points }) => {
    const [x, y] = points[0];
    return points.length === 1
      ? `<circle fill="${color}" cx="${x}" cy="${y}" r="1.75"/>`
      : `<polyline stroke="${color}" points="${points.join(' ')}"/>`;
  });
  writeFileSync(
    file,
    [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600">',
      '<rect width="960" height="600" fill="white"/>',
      '<g fill="none" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">',
      ...shapes,
      '</g></svg>',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  );
  return file;
}

function prepare(item) {
  const notes = item.notes.trim();
  if (item.type === 'ask') {
    if (!notes) throw new Error('Enter an answer before finishing.');
    return `Question\n${item.question}\n\nAnswer\n${notes}`;
  }
  if (item.type === 'sketch') {
    if (!item.strokes.length) throw new Error('Draw something before finishing.');
    item.sketchPath = exportSketch(item);
    return [`Sketch · ${item.title}`, item.sketchPath, notes].filter(Boolean).join('\n\n');
  }
  if (!notes && !item.comments.length) throw new Error('Add a comment or a summary before finishing.');
  const lines = item.source.split('\n');
  const pins = item.comments
    .slice()
    .sort((a, b) => a.line - b.line)
    .map((c) => `Line ${c.line} · ${lines[c.line - 1].trim().slice(0, 160)}\n${c.text}`);
  return [`Review · ${item.path}`, ...pins, notes].filter(Boolean).join('\n\n');
}

export function change(ws, action, data) {
  return update(ws.id, (draft) => {
    const item = draft.reviews.find((r) => r.id === data.id);
    if (!item) throw new Error('Review not found.');
    if (data.revision !== item.revision)
      throw new Error('This draft has changed. Reload it before editing.');
    if (action === 'review.reopen' && item.status === 'ready') {
      item.status = 'draft';
      delete item.feedback;
      delete item.sketchPath;
    } else {
      if (item.status !== 'draft') throw new Error('This review is locked.');
      if (!['review.save', 'review.finish'].includes(action)) throw new Error('Unknown review action.');
      if ('notes' in data) item.notes = text(data.notes, 'Notes', 16000);
      if (item.type === 'review' && 'comments' in data)
        item.comments = parseComments(data.comments, item.source);
      if (item.type === 'sketch' && 'strokes' in data) item.strokes = parseStrokes(data.strokes);
      if (action === 'review.finish') {
        item.feedback = prepare(item);
        item.status = 'ready';
      }
    }
    item.revision++;
    item.updatedAt = Date.now();
  });
}
