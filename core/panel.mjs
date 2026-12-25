import { emitKeypressEvents } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { get, perform } from './store.mjs';
import { dispatch } from './actions.mjs';
import { conversations } from './conversations.mjs';
import { currentDecisions } from './decisions.mjs';
import { checkCitations } from './insights.mjs';
import { sourceList } from './sources.mjs';

const sections = ['Project', 'Tasks', 'Agents', 'Note', 'Reviews'];
const groups = [
  ['waiting', 'Waiting', 'w', 215],
  ['doing', 'Doing', 'd', 111],
  ['todo', 'To do', 't', 248],
  ['done', 'Done', 'x', 78],
];

function clean(value) {
  return stripVTControlCharacters(String(value ?? ''))
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

// Most Rex users keep this in a narrow split. Reserve a cell for autowrap
// and budget two for non-Latin characters so wide glyphs do not spill.
export function fit(value, limit) {
  if (limit < 1) return '';
  if (value.length * 2 <= limit) return value;
  let width = 0;
  let prefix = '';
  for (const ch of value) {
    const next = width + (ch.codePointAt(0) > 255 ? 2 : 1);
    if (next > limit) return prefix + '…';
    if (next < limit) prefix += ch;
    width = next;
  }
  return value;
}

// Inspect only linked records. Opening a panel never runs discovery, registers
// agents or launches a model. Keep file reads out of the redraw and idle paths.
function snapshot(ws) {
  checkCitations(ws);
  return { ...ws, sources: sourceList(ws), conversations: conversations(ws) };
}

function overview(ws, rows, group) {
  const sources = (ws.sources ?? []).filter((s) => !s.parked && s.status !== 'superseded');
  const names = new Map(sources.map((s) => [s.id, s.title]));
  const decisions = currentDecisions(ws);
  group('Current decisions  ' + decisions.length);
  for (const d of decisions.slice(-3).reverse()) {
    const source = d.sourceId === 'note' ? 'Current note' : names.get(d.sourceId);
    rows.push({
      id: 'decision:' + d.id,
      title: (d.citationChanged ? 'Check · ' : '') + d.text,
      detail: [d.scope, source, d.line && 'line ' + d.line].filter(Boolean).join(' · '),
    });
  }

  const changed = sources.filter((s) => s.freshness === 'missing' ||
    (!s.delivered && (s.affected || s.freshness === 'changed')));
  group('Check sources  ' + changed.length + ' of ' + sources.length, changed.length ? 215 : 115);
  for (const s of changed.slice(0, 3)) {
    const reason = s.freshness === 'missing' ? 'Missing' : s.affected ? 'Input' : 'Changed';
    const inputs = s.changedInputs?.map((id) => names.get(id) || id);
    rows.push({
      id: 'source:' + s.id, title: reason + ' · ' + s.title,
      detail: inputs?.length ? 'Check ' + inputs.join(', ') : s.path,
    });
  }

  const open = groups.slice(0, -1).flatMap(([status, name]) =>
    ws.tasks.filter((task) => task.status === status).map((task) => ({ task, name })));
  group('Open tasks  ' + open.length + '  [1]', 111);
  for (const { task, name } of open.slice(0, 3))
    rows.push({ id: task.id, title: name + ' · ' + task.title, detail: task.detail, status: task.status });

  const chats = ws.conversations ?? [];
  group('Recent chats  ' + chats.length);
  for (const chat of chats.slice(0, 2))
    rows.push({
      id: 'chat:' + chat.tool + ':' + chat.threadId,
      title: chat.title || chat.tool + ' · ' + chat.threadId,
      detail: [chat.tool, chat.threadId, chat.folder].filter(Boolean).join(' · '),
    });
  group('Registered agents  ' + ws.agents.length + '  [2]');
  for (const a of ws.agents.slice(-2).reverse())
    rows.push({ id: 'agent:' + a.id, title: a.tool + ' · ' + (a.role || a.threadId || a.id),
      detail: 'Block ' + a.blockId });
  if (ws.note) {
    group('Current note  [3]');
    rows.push({ id: 'note', title: ws.note });
  }
  if (ws.reviews.length) group('Reviews  ' + ws.reviews.length + '  [4]');
}

function items(ws, view, limit) {
  const rows = [];
  const group = (title, color = 115) => rows.push({ label: true, title, color });
  if (view === 0) {
    overview(ws, rows, group);
  } else if (view === 1) {
    for (const [status, name, key, color] of groups) {
      const tasks = ws.tasks.filter((t) => t.status === status);
      group(name + '  ' + tasks.length + '   [' + key + ']', color);
      for (const task of tasks)
        rows.push({ id: task.id, title: task.title, detail: task.detail, status });
    }
  } else if (view === 2) {
    group('Registered agents  ' + ws.agents.length);
    for (const a of ws.agents)
      rows.push({
        id: a.id,
        title: a.tool + '  ' + (a.threadId || a.id),
        detail: 'Block ' + a.blockId,
      });
  } else if (view === 3) {
    group('Current note');
    let i = 0;
    for (const line of ws.note.split('\n')) {
      let rest = clean(line);
      while (rest) {
        const chunk = fit(rest, Math.max(4, limit));
        const length = chunk === rest ? chunk.length : chunk.length - 1;
        rows.push({ id: 'line' + i++, title: rest.slice(0, length) });
        rest = rest.slice(length);
      }
    }
  } else {
    group('Reviews  ' + ws.reviews.length);
    for (const review of [...ws.reviews].reverse())
      rows.push({
        id: review.id,
        title: review.status + '  ' + review.title,
        detail: review.feedback || review.notes || review.question || review.path || review.type,
      });
  }
  return rows;
}

export function render(ws, state = {}, columns = 80, height = 24, color = false) {
  const view = state.view ?? 0;
  const width = Math.max(0, columns - 1);
  const paint = (text, tint, active = false) => {
    const line = fit(clean(text), width);
    if (!color) return line;
    return '\x1b[' + (active ? '1;7;' : '') + '38;5;' + tint + 'm' + line + '\x1b[0m';
  };
  const rows = items(ws, view, width - 2);
  const visible = rows.filter((row) => !row.label);
  const index = Math.max(
    0,
    visible.findIndex((row) => row.id === state.selectedId),
  );
  const selected = visible[index];
  const cursor = rows.indexOf(selected);
  const shortcuts = view === 0 && !ws.archived && height >= 8 && !state.catchUp;
  const footer = shortcuts ? 3 : 2;
  const page = Math.max(1, height - 2 - footer);
  const offset = Math.max(0, Math.min(rows.length - page, cursor - Math.floor(page / 2)));
  const tabs = sections.map((s, i) => (i === view ? '[' + i + ' ' + s + ']' : i + ' ' + s)).join(' ');
  const lines = [
    paint((ws.archived ? '[Archived] ' : '') + ws.name, 121),
    paint(width >= tabs.length ? tabs : view + ' ' + sections[view] + ' · Tab Next', 252),
  ];
  for (const row of rows.slice(offset, offset + page)) {
    const active = row === selected;
    if (row.label) lines.push(paint(row.title, row.color));
    else lines.push(paint((active ? '> ' : '- ') + clean(row.title), active ? 121 : 254, active));
  }
  while (lines.length < height - footer) lines.push('');
  const hint = view === 1 && !ws.archived && selected ? 'w Wait d Doing t To do x Done' : '';
  const empty = [
    ws.archived ? 'No project activity' : 'n Add a task',
    ws.archived ? 'No tasks yet' : 'No tasks yet · n New task',
    'No registered agents',
    'No current note',
    'No reviews yet',
  ];
  if (state.catchUp) {
    lines.push(paint('Launch catch-up · ' + (ws.catchUp?.tool || 'codex'), 121));
    lines.push(paint('b Brief only  r Review  Esc Cancel', 115));
  } else if (state.draft !== undefined) {
    const tail = Array.from(state.draft)
      .slice(-Math.max(1, width - 9))
      .join('');
    lines.push(paint('Task › ' + tail + '▏', 121));
    lines.push(paint(state.message || 'Enter Save   Esc Cancel', 115));
  } else {
    const add = view === 1 && !ws.archived ? 'n Add ' : '';
    lines.push(
      paint(state.message || (selected ? selected.detail || selected.title : empty[view]), 250),
    );
    if (shortcuts) lines.push(paint('o Dashboard  c Catch-up  n Add', 121));
    lines.push(paint((view === 0 ? 'r Refresh ' : add + '0 Project ') + 'q Quit j/k Move ' + hint, 115));
  }
  return { text: lines.slice(0, height).join('\n'), selected, visible, index };
}

// A catch-up always needs a separate mode choice. Keep accidental keystrokes
// in the chooser out of the task and navigation handlers.
export function shortcut(ws, state, key, invoke = dispatch) {
  if (ws.archived) return false;
  try {
    if (state.catchUp) {
      if (key === 'escape' || key === 'q') state.catchUp = false;
      else if (key === 'b' || key === 'r') {
        state.catchUp = false;
        const mode = key === 'b' ? 'brief' : 'review';
        invoke({ action: 'rex.catch-up', id: ws.id, data: { mode } });
        state.message = 'Launched ' + mode + ' in Rex';
      }
    } else if (key === 'o') {
      invoke({ action: 'rex.dashboard', id: ws.id });
      state.message = 'Opened dashboard in Rex';
    } else if (key === 'c') state.catchUp = true;
    else return false;
  } catch (error) {
    state.message = error.message;
  }
  return true;
}

export async function panel(id) {
  const { stdin, stdout } = process;
  let ws = get(id);
  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write(render(ws, { view: 1 }, 100, Math.max(10, ws.tasks.length + 8)).text + '\n');
    return;
  }
  const state = { view: 0 };
  ws = snapshot(ws);
  const wasRaw = stdin.isRaw;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
  let frame;
  let pasting = false;
  let timer;
  let finish;
  const done = new Promise((resolve) => {
    finish = resolve;
  });
  function draw() {
    try {
      frame = render(ws, state, stdout.columns || 80, stdout.rows || 24, !process.env.NO_COLOR);
      state.selectedId = frame.selected?.id;
      stdout.write(
        '\x1b[H' +
          frame.text
            .split('\n')
            .map((line) => line + '\x1b[K')
            .join('\r\n') +
          '\x1b[J',
      );
    } catch (error) {
      finish(error);
    }
  }
  function refresh(force = false) {
    try {
      const latest = get(id);
      if (force || ws.updatedAt !== latest.updatedAt) {
        ws = state.view === 0 ? snapshot(latest) : latest;
        if (latest.archived) state.catchUp = false;
        draw();
      }
    } catch (error) {
      finish(error);
    }
  }
  function keypress(ch, key) {
    if (!key) return;
    if (key.name === 'paste-start') pasting = true;
    if (key.name === 'paste-end') {
      pasting = false;
      return;
    }
    if (pasting) {
      if (
        state.draft !== undefined &&
        ch &&
        !key.ctrl &&
        !key.meta &&
        !/[\p{Cc}\p{Cf}]/u.test(ch) &&
        state.draft.length < 500
      ) {
        state.draft += ch;
        draw();
      }
      return;
    }
    if (key.ctrl && ['c', 'd', 'z'].includes(key.name)) return finish();
    if (key.ctrl || key.meta) return;
    state.message = '';
    if (state.draft !== undefined) {
      if (key.name === 'escape') delete state.draft;
      else if (key.name === 'return' || key.name === 'enter') {
        try {
          ws = perform(id, 'task.add', { title: state.draft });
          state.selectedId = ws.tasks.at(-1).id;
          delete state.draft;
          state.message = 'Task added';
        } catch (error) {
          state.message = error.message;
        }
      } else if (key.name === 'backspace') state.draft = Array.from(state.draft).slice(0, -1).join('');
      else if (ch && !/[\p{Cc}\p{Cf}]/u.test(ch) && state.draft.length < 500) state.draft += ch;
      return draw();
    }
    if (shortcut(ws, state, key.name === 'escape' ? 'escape' : ch)) return draw();
    if (key.name === 'escape' || ch === 'q') return finish();
    if (ch === 'r') {
      state.message = 'Refreshed';
      return refresh(true);
    }
    if (state.view <= 1 && !ws.archived && ch === 'n') {
      state.view = 1;
      state.draft = '';
      return draw();
    }
    if (key.name === 'tab' || /^[0-4]$/.test(ch)) {
      const count = sections.length;
      state.view = key.name === 'tab' ? (state.view + (key.shift ? count - 1 : 1)) % count : Number(ch);
      state.selectedId = undefined;
      if (state.view === 0) return refresh(true);
    } else if (['up', 'down', 'j', 'k'].includes(key.name)) {
      const step = ['up', 'k'].includes(key.name) ? -1 : 1;
      state.selectedId = frame.visible[frame.index + step]?.id ?? state.selectedId;
    } else if (state.view <= 1 && !ws.archived && frame.selected?.status) {
      const status = groups.find((group) => group[2] === ch)?.[0];
      if (status && status !== frame.selected.status) {
        try {
          ws = perform(id, 'task.edit', {
            id: frame.selected.id,
            status,
            expectedStatus: frame.selected.status,
          });
          state.view = 1;
          state.message = 'Moved to ' + groups.find((group) => group[0] === status)[1];
        } catch (error) {
          state.message = error.message;
        }
      }
    }
    draw();
  }
  try {
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdout.write('\x1b[?1049h\x1b[?25l\x1b[?2004h');
    for (const signal of signals) process.once(signal, finish);
    stdin.once('end', finish);
    stdin.on('keypress', keypress);
    stdout.on('resize', draw);
    timer = setInterval(refresh, 1500);
    draw();
    const result = await done;
    if (result instanceof Error) throw result;
  } finally {
    clearInterval(timer);
    for (const signal of signals) process.off(signal, finish);
    stdin.off('end', finish);
    stdin.off('keypress', keypress);
    stdout.off('resize', draw);
    stdin.pause();
    stdout.write('\x1b[0m\x1b[?2004l\x1b[?25h\x1b[?1049l');
    stdin.setRawMode(wasRaw);
  }
}
