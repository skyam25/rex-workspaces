import { renderReview } from './reviews.js';

const $ = (q) => document.querySelector(q);
const view = $('#view'),
  dialog = $('dialog'),
  nav = $('nav');
const hash = new URLSearchParams(location.hash.slice(1));
const token = hash.get('token') || sessionStorage.rwsToken;
if (token) sessionStorage.rwsToken = token;
history.replaceState(null, '', location.pathname);
let selected = hash.get('id') || sessionStorage.selected,
  review = hash.get('review');
let page = review ? 'Reviews' : 'Project',
  navigation = 0,
  ws,
  rows = [],
  status = {},
  toastTimer,
  mode = 'List',
  menu = false;
const stages = { doing: 'In progress', waiting: 'Waiting', todo: 'To do', done: 'Done' };
const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (n) =>
  n ? new Date(n).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
const titleCase = (s) => s[0].toUpperCase() + s.slice(1);
const paths = {
  Project: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Tasks: 'M4 5h2v2H4z M10 6h10 M4 11h2v2H4z M10 12h10 M4 17h2v2H4z M10 18h10',
  Memory: 'M12 6Q7 3 3 5v14q4-2 9 1 5-3 9-1V5q-4-2-9 1v14',
  Reviews: 'M4 5h16v12H9l-5 4z M8 9h8 M8 13h5',
  Outputs: 'M3 6h7l2 2h9v12H3z M3 11h18',
  Agents: 'M5 5h14q2 0 2 2v11q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M7 10l3 3-3 3 M13 16h4',
  plus: 'M5 12h14 M12 5v14',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M16 15l5 6',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  import: 'M12 3v11 M7 9l5 5 5-5 M4 15v5h16v-5',
  refresh: 'M19 10a7.5 7.5 0 1 0-1 7 M19 4v6h-6',
  arrow: 'M5 19L19 5 M7 5h12v12',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  folder: 'M3 5h7l2 3h9v11H3z',
  pen: 'M4 20l1-5L17 3l4 4L9 19z M14 6l4 4',
  close: 'M6 6l12 12 M18 6L6 18',
  board: 'M3 5h7v14H3z M14 5h7v14h-7z',
};
const icon = (k) =>
  '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
function btn(cmd, label, cls = '', id = '', attr = '') {
  return (
    '<button data-cmd="' +
    cmd +
    '" data-id="' +
    escape(id) +
    '" class="' +
    cls +
    '" ' +
    attr +
    '>' +
    label +
    '</button>'
  );
}
const mini = (cmd, k, title, id = '') =>
  btn(cmd, icon(k), 'mini', id, 'aria-label="' + title + '" title="' + title + '"');
function toast(text) {
  const el = $('output');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4200);
}
async function api(action, data = {}, id = selected) {
  const res = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, id, data }),
  });
  if (!res.ok) throw Error((await res.json()).error);
  return action === 'artifact.download' ? res.blob() : res.json();
}
function problem(e) {
  if (dialog.open && dialog.querySelector('.error'))
    dialog.querySelector('.error').textContent = e.message;
  else toast(e.message);
}
function modal(title, content, save, submit = 'Save') {
  dialog.innerHTML =
    '<form><div class="row"><h2>' +
    escape(title) +
    '</h2>' +
    btn('close', icon('close'), 'mini', '', 'type="button" aria-label="Close"') +
    '</div>' +
    content +
    '<div class="error" role="alert"></div>' +
    (save
      ? '<footer>' +
        btn('close', 'Cancel', 'btn', '', 'type="button"') +
        '<button class="btn primary" type="submit">' +
        submit +
        '</button></footer>'
      : '') +
    '</form>';
  const form = dialog.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!save || form.ariaBusy === 'true' || form.querySelector('.folders:not([hidden])')) return;
    form.ariaBusy = 'true';
    try {
      await save(Object.fromEntries(new FormData(form)));
      if (form.isConnected) dialog.close();
    } catch (e) {
      problem(e);
    } finally {
      form.ariaBusy = 'false';
    }
  };
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input,textarea')?.focus();
}
const input = (name, label, value = '', ph = '', required = true) =>
  '<label>' +
  label +
  '<input name="' +
  name +
  '" value="' +
  escape(value) +
  '" placeholder="' +
  escape(ph) +
  '" ' +
  (required ? 'required' : '') +
  '></label>';
const area = (name, label, value = '', n = 5) =>
  '<label>' +
  label +
  '<textarea name="' +
  name +
  '" rows="' +
  n +
  '">' +
  escape(value) +
  '</textarea></label>';
const select = (name, label, values, value) =>
  '<label>' +
  label +
  '<select name="' +
  name +
  '">' +
  Object.entries(values)
    .map(
      ([k, v]) =>
        '<option value="' +
        escape(k) +
        '" ' +
        (value === k ? 'selected' : '') +
        '>' +
        escape(v) +
        '</option>',
    )
    .join('') +
  '</select></label>';
const add = (cmd, label, id) => btn(cmd, icon('plus') + label, 'btn primary', id);
const empty = (title, text, action = '') =>
  '<section class="empty"><h3>' + title + '</h3><p>' + text + '</p>' + action + '</section>';
const group = (title, body, action = '') =>
  '<div class="group"><div class="row"><h3>' + title + '</h3>' + action + '</div>' + body + '</div>';
const count = (v) => '<small>' + v + '</small>';
function shell() {
  const active = rows.filter((x) => !x.archived);
  nav.classList.toggle('shown', menu);
  nav.innerHTML =
    '<div class="brand"><span class="mark"><i></i><i></i><i></i></span>Rex Workspaces' +
    btn('menu', icon('close'), 'mini mobile') +
    '</div>' +
    (ws
      ? btn('search', icon('search') + 'Search<kbd>⌘ K</kbd>', 'find') +
        ['Project', 'Tasks', 'Reviews', 'Agents', 'Outputs', 'Memory']
          .map((p) =>
            btn(
              'page',
              icon(p) + p + (p === 'Reviews' ? count(ws.reviews.length) : ''),
              p === page ? 'active' : '',
              p,
            ),
          )
          .join('')
      : '') +
    '<div class="row section">Workspaces' +
    mini('new', 'plus', 'New workspace') +
    '</div><div class="spaces">' +
    (active
      .map((r) =>
        btn(
          'choose',
          icon('folder') +
            '<span>' +
            escape(r.name) +
            '</span>' +
            (r.waiting ? '<b>' + r.waiting + '</b>' : ''),
          r.id === selected ? 'active' : '',
          r.id,
        ),
      )
      .join('') || '<p class="hint">No active workspaces</p>') +
    '</div><div class="bottom">' +
    btn('import', icon('import') + 'Import from Herdr') +
    btn('archived', icon('archive') + 'Archive') +
    '<div class="server"><i class="' +
    (status.ok ? 'online' : '') +
    '"></i>' +
    escape(status.ok ? 'Rex ' + status.version : 'Rex offline') +
    '</div></div>';
  $('#bar').innerHTML =
    btn('menu', icon('menu'), 'mini mobile', '', 'aria-label="Menu"') +
    (ws
      ? btn('settings', icon('folder') + '<span>' + escape(ws.name) + '</span>', 'crumb') +
        '<span class="divider">/</span>' +
        page
      : '<span>Workspaces</span>') +
    '<div class="spacer"></div>' +
    mini('refresh', 'refresh', 'Refresh') +
    (ws
      ? ws.archived
        ? btn('restore', 'Restore', 'btn primary')
        : btn('open', 'Open in Rex ' + icon('arrow'), 'btn')
      : '');
  document.title = ws ? ws.name + ' · ' + page : 'Rex Workspaces';
}
function taskRow(t) {
  return (
    '<div class="task ' +
    t.status +
    '">' +
    btn(
      'toggle',
      '<i></i>',
      'check',
      t.id,
      'aria-label="' + (t.status === 'done' ? 'Reopen' : 'Complete') + ' ' + escape(t.title) + '"',
    ) +
    btn(
      'edit',
      '<strong>' +
        escape(t.title) +
        '</strong>' +
        (t.detail ? '<span>' + escape(t.detail) + '</span>' : ''),
      'taskname',
      t.id,
    ) +
    '<select class="switch" aria-label="Status for ' +
    escape(t.title) +
    '" data-task="' +
    escape(t.id) +
    '">' +
    Object.entries(stages)
      .map(
        ([key, value]) =>
          '<option value="' +
          key +
          '" ' +
          (t.status === key ? 'selected' : '') +
          '>' +
          value +
          '</option>',
      )
      .join('') +
    '</select></div>'
  );
}
function tasks() {
  const groups = Object.entries(stages)
    .map(([key, title]) => {
      const items = ws.tasks.filter((t) => t.status === key);
      return (
        '<section class="lane ' +
        key +
        '"><div class="lanehead"><i></i>' +
        title +
        count(items.length) +
        mini('task', 'plus', 'Add task to ' + title, key) +
        '</div>' +
        items.map(taskRow).join('') +
        (!items.length || mode === 'Board'
          ? btn('task', icon('plus') + 'Add task', 'inline', key)
          : '') +
        '</section>'
      );
    })
    .join('');
  const finished = ws.tasks.filter((t) => t.status === 'done').length;
  return (
    '<div class="row heading"><h1>Tasks</h1>' +
    add('task', 'New task', 'todo') +
    '</div><div class="row toolbar"><div class="seg">' +
    ['List', 'Board']
      .map((v) => btn('mode', icon(v === 'List' ? 'Tasks' : 'board') + v, v === mode ? 'chosen' : '', v))
      .join('') +
    '</div><div class="progress"><progress value="' +
    finished +
    '" max="' +
    (ws.tasks.length || 1) +
    '"></progress>' +
    finished +
    ' of ' +
    ws.tasks.length +
    ' done</div></div>' +
    '<div class="' +
    (mode === 'Board' ? 'board' : 'columns') +
    '"><div class="lanes">' +
    groups +
    '</div>' +
    (mode === 'Board'
      ? ''
      : '<aside>' +
        group(
          'Current note',
          ws.note
            ? '<p class="excerpt">' + escape(ws.note) + '</p>'
            : btn('note', 'Add project context', 'link'),
          mini('note', 'pen', 'Edit current note'),
        ) +
        group(
          'Recent reviews',
          ws.reviews.length
            ? ws.reviews.slice(-4).reverse().map(reviewLink).join('')
            : '<p class="hint">No reviews yet</p>',
          mini('start', 'plus', 'New review', 'review'),
        ) +
        group(
          'Agents',
          ws.agents.length
            ? ws.agents
                .slice(-3)
                .map((a) =>
                  btn(
                    'agent',
                    icon('Agents') + escape(titleCase(a.tool)) + ' · ' + escape(a.threadId.slice(0, 8)),
                    'line',
                    a.id,
                  ),
                )
                .join('')
            : btn('launch', 'Launch an agent', 'link'),
        ) +
        '</aside>') +
    '</div>'
  );
}
function reviewLink(r) {
  return btn(
    'review',
    '<span>' + escape(r.title) + '</span><small>' + escape(r.status) + '</small>',
    'line',
    r.id,
  );
}
const relations = { derived: 'Based on', supersedes: 'Replaces', related: 'Related to' };
const threadKey = (a) => a.tool + ':' + a.threadId;
const needsCheck = (s) =>
  s.freshness === 'missing' || (!s.delivered && (s.affected || s.freshness === 'changed'));
function sourceState(s) {
  if (s.status === 'superseded') return 'Superseded';
  if (s.freshness === 'missing') return 'Unavailable';
  if (s.delivered) return 'Delivered';
  if (s.reviewInputs?.length) return 'Check references';
  if (s.affected) return 'Check origin';
  return { changed: 'File changed', unverified: 'Unverified', unchanged: 'Unchanged' }[s.freshness];
}
function decisionEntry(decision, compact = false) {
  const source = ws.sources?.find((s) => s.id === decision.sourceId);
  const note = decision.sourceId === 'note';
  const title = note ? 'Current note' : source?.title;
  const changedNote = note && decision.citationChanged;
  const citation = changedNote
    ? '<p class="hint">Earlier note · line ' + escape(decision.line) + '</p>'
    : title
    ? folderButton(note ? 'citation' : 'passage', escape(title) + ' · line ' + escape(decision.line) + icon('arrow'),
        note ? 'note' : decision.id, 'link citation')
    : '';
  const prior = !ws.currentDecisions.some((d) => d.id === decision.id);
  const replacement = prior &&
    ws.decisions.find((item) => item.id === (decision.supersededBy || decision.replacedBy));
  const status = prior
    ? 'Superseded' + (replacement ? ' · ' + replacement.text.slice(0, 120) : '')
    : '';
  const warning = source && decision.citationChanged === true ? 'Citation changed or unavailable' : '';
  const meta = [compact ? '' : date(decision.createdAt), decision.scope, status, warning].filter(Boolean);
  return '<article class="decision-entry">' +
    (meta.length ? '<p class="hint">' + escape(meta.join(' · ')) + '</p>' : '') +
    '<p class="' + (compact ? 'excerpt' : 'prose') + '">' + escape(decision.text) + '</p>' +
    citation + '</article>';
}
function suggestions(byId) {
  if (!ws.insights || ws.archived) return '';
  const { suggestions, duplicates, skipped, method, similarityOmitted } = ws.insights;
  const total = suggestions.length + duplicates.length;
  const title = (id) => id === 'note' ? 'Current note' : escape(byId.get(id)?.title || id);
  const omissions = (similarityOmitted
    ? '<p class="hint">Checked ' + similarityOmitted + ' more files for decisions and exact copies only.</p>'
    : '') + (skipped.length
    ? '<details><summary>Not analyzed · ' + skipped.length + '</summary>' +
      skipped.map((item) => '<p class="hint">' + title(item.id) + ' · ' +
        escape(item.reason) + '</p>').join('') + '</details>'
    : '');
  if (!total) return omissions;
  return '<details class="suggestions"><summary>Review suggestions · ' + total + '</summary>' +
    suggestions.map((item) => btn('consider',
      '<span>' + escape(item.text) + '<em>' + title(item.sourceId) + ' · line ' +
      escape(item.line) + '</em></span><small>' +
      (item.possibleConflictIds.length ? 'Check conflict' : 'Decision') + '</small>',
      'line', item.id)).join('') +
    duplicates.map((item) => btn('compare',
      '<span>' + title(item.left) + ' & ' + title(item.right) + '<em>' + escape(item.reason) +
      '</em></span><small>Possible duplicate</small>', 'line', item.id)).join('') +
    (method ? '<p class="hint">Comparison method · ' + escape(method) + '</p>' : '') +
    '</details>' + omissions;
}
function sourceLink(id, label) {
  if (id === 'note') return folderButton('citation', escape(label) + ' · Current note', id, 'line');
  const source = ws.sources.find((s) => s.id === id);
  if (!source) throw Error('Source unavailable. Refresh the project.');
  return folderButton('source', '<span>' + escape(label) + ' · ' + escape(source.title) +
    '<em>' + escape(source.path) + '</em></span>' + icon('arrow'), id, 'line evidence');
}
function considerDecision(id) {
  const d = ws.insights.suggestions.find((s) => s.id === id);
  if (!d) throw Error('Suggestion unavailable. Refresh the project.');
  const active = ws.currentDecisions.slice().reverse();
  const conflicts = active.filter((item) => d.possibleConflictIds.includes(item.id));
  const options = { '': 'Choose how to resolve', keep: 'Keep existing decisions too' };
  for (const item of conflicts.length ? conflicts : active)
    options[item.id] = 'Replace · ' + [item.scope, item.text].filter(Boolean).join(' · ');
  modal(
    'Review decision',
    '<p class="prose">' + escape(d.text) + '</p>' +
      sourceLink(d.sourceId, 'Line ' + d.line) +
      (conflicts.length
        ? '<h3 class="conflict">Possible conflict</h3>' + conflicts.map((item) => decisionEntry(item)).join('')
        : '') +
      input('scope', 'Applies to (optional)', d.scope || '', 'For example, pilot customers', false) +
      (active.length ? select('replaces', 'Existing decisions', options, conflicts.length ? '' : 'keep') : '') +
      folderButton('ignoreDecision', 'Dismiss suggestion', id, 'link'),
    ({ scope, replaces }) => {
      if (conflicts.length && !replaces) throw Error('Choose what to keep or replace.');
      return mutate('decision.resolve', { id, choice: 'accept', scope, replaces: replaces || undefined });
    },
    'Accept decision',
  );
}
function compareSources(id) {
  const match = ws.insights.duplicates.find((item) => item.id === id);
  if (!match) throw Error('Suggestion unavailable. Refresh the project.');
  modal(
    'Possible duplicate',
    '<p>' + escape(match.reason) + '</p>' +
      sourceLink(match.left, 'A') + sourceLink(match.right, 'B') +
      select('choice', 'What should happen?', {
        '': 'Choose an action',
        related: 'Mark as related',
        dismiss: 'Dismiss this match',
        left: 'Keep A and park B',
        right: 'Keep B and park A',
      }, '') +
      '<p class="hint">Parking hides the source from current context. Both original files stay in place.</p>',
    ({ choice }) => {
      if (!choice) throw Error('Choose an action for this pair.');
      return mutate('duplicate.resolve', choice === 'left' || choice === 'right'
        ? { id, choice: 'keep', keep: match[choice] }
        : { id, choice });
    },
    'Apply',
  );
}
async function previewBrief() {
  const request = navigation;
  const brief = await api('brief');
  if (request !== navigation || dialog.open) return;
  modal(
    'Session context',
    '<p>With the SessionStart hook installed, this workspace can send a brief to Claude Code or Codex when you start a session in Rex.</p>' +
      (ws.recallFolders?.length ? '<p class="hint">' + recallHint + '</p>' : '') +
      '<p class="hint">Preview based on current project information</p>' +
      '<pre class="brief">' + escape(brief.text) + '</pre>' +
      '<p class="hint">Changes apply to future sessions in this workspace only.</p>',
    () => mutate('context.set', { enabled: !ws.autoContext }),
    ws.autoContext ? 'Turn off automatic context' : 'Enable automatic context',
  );
}
const recallHint = 'For past chats, the startup brief shares only counts and references. Agents can request excerpts with <code>rws recall</code>.';

function sessionDetails(id, session) {
  const key = '<code class="hint">' + escape(id) + '</code>';
  if (!session) return '<strong>Unavailable in local Rex</strong>' + key;
  const folders = [...new Set(session.folders)];
  return '<strong>' + escape(session.label || 'Untitled session') + '</strong>' + key +
    '<span>' + session.tabs + (session.tabs === 1 ? ' tab' : ' tabs') + ' · ' +
    session.panes + (session.panes === 1 ? ' pane' : ' panes') + '</span>' +
    (folders.length > 1 ? '<strong class="mixed">Multiple folders. Check that the whole session belongs here.</strong>' : '') +
    folders.map((path) => '<span class="hint">' + escape(path) + '</span>').join('');
}
async function manageSessions() {
  const workspace = ws;
  modal('Rex session', '<p role="status">Loading local sessions…</p>');
  const loading = dialog.querySelector('[role=status]');
  let inventory, failure;
  try {
    inventory = await api('rex.sessions');
  } catch (error) {
    // A saved link can still be removed while the local Rex server is offline.
    failure = error;
    inventory = { linkedId: workspace.sessionId, sessions: [] };
  }
  if (!dialog.open || !loading.isConnected) return;
  const { linkedId, sessions, hostId, instanceId } = inventory;
  const current = sessions.find((s) => s.sessionId === linkedId);
  const others = sessions.filter((s) => s.sessionId !== linkedId);
  const linked = linkedId ? '<h3>Linked session</h3><div class="rex-session">' +
    sessionDetails(linkedId, current) + '</div>' : '';
  const choices = others.map((s) =>
    '<div class="rex-session">' + sessionDetails(s.sessionId, s) +
    (s.linkedName != null ? '<span class="hint">Linked to ' + escape(s.linkedName) + '</span>' :
      '<button type="button" class="btn" data-session="' + escape(s.sessionId) + '">Choose</button>') +
    '</div>').join('');
  modal('Rex session',
    '<p>Choose one local session for future agent launches in ' + escape(workspace.name) +
    '. Linking leaves folders and chat history settings unchanged.</p>' +
    (linked ? linked + '<button type="button" class="link" data-unlink>Unlink session</button>' : '') +
    (failure ? '' : choices ? '<h3 class="rex-options">Local sessions</h3>' + choices :
      '<p class="hint">No ' + (linkedId ? 'other ' : '') + 'local sessions found.</p>'));
  if (failure) problem(failure);
  function confirmChange(next) {
    const action = !next ? 'Unlink session' : linkedId ? 'Replace link' : 'Link session';
    modal(action + '?',
      '<p>Workspace · ' + escape(workspace.name) + '</p>' + linked +
      (next ? '<h3>New launch destination</h3><div class="rex-session">' +
        sessionDetails(next.sessionId, next) + '</div>' : '') +
      (linkedId ? '<p>Agents in the previously linked session will detach from this workspace. Existing tabs stay open. Running programs and dashboards keep their original settings.</p>' : ''),
      () => {
        if (workspace !== ws) throw Error('Workspace changed. Reopen the session list.');
        return next ? mutate('rex.link', {
          sessionId: next.sessionId, version: next.version, previous: linkedId, hostId, instanceId,
        }) : mutate('rex.unlink', { previous: linkedId });
      }, action);
    dialog.querySelector('[data-cmd=close]').focus();
  }
  for (const button of dialog.querySelectorAll('[data-session]')) {
    const target = others.find((s) => s.sessionId === button.dataset.session);
    if (target) button.onclick = () => confirmChange(target);
  }
  dialog.querySelector('[data-unlink]')?.addEventListener('click', () => confirmChange(null));
  dialog.querySelector('[data-cmd=close]').focus();
}

function projectFolder(path, index) {
  const toggle = (cmd, label, folders) => ws.archived ? '' : btn(cmd,
    '<i aria-hidden="true"></i>' + label, 'organize-toggle', path,
    'aria-pressed="' + !!folders?.includes(path) + '" aria-label="' + label + ' · ' + escape(path) + '"');
  return '<div class="project-folder">' + icon('folder') +
    '<span>' + escape(path) + (index ? '' : '<small>Primary folder</small>') +
    toggle('organize', 'Auto-organize', ws.organizedFolders) +
    toggle('recall', 'Connect Codex history', ws.recallFolders) + '</span>' +
    (index && !ws.archived ? mini('detach', 'close', 'Detach ' + escape(path), path) : '') +
    '</div>';
}

function sourceGroups(items, sourceRow) {
  const groups = new Map();
  for (const item of items) {
    const label = needsCheck(item) ? 'Needs review' : item.delivered ? 'Delivered' :
      item.category || (item.automatic ? 'Other files' : 'Tracked manually');
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }
  const order = (name) => name === 'Needs review' ? 0 : name === 'Delivered' ? 2 : 1;
  const section = (key, label, total, open, body) =>
    '<details class="source-group" data-group="' + escape(key) + '"' +
      (open ? ' open' : '') + '><summary>' + escape(label) + count(total) + '</summary>' +
      body + '</details>';
  return [...groups].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([label, rows]) => {
      const open = label === 'Needs review' ? rows.length <= 10 : label !== 'Delivered' && items.length <= 10;
      rows.sort((a, b) => (a.topic || '').localeCompare(b.topic || '') || a.title.localeCompare(b.title));
      const topics = Map.groupBy(rows, (s) => s.topic || 'Other');
      const nested = rows.length > 10 && topics.size > 1 && topics.size <= rows.length / 2;
      return section(label, label, rows.length, open, nested
        ? [...topics].map(([topic, sources]) => section(JSON.stringify([label, topic]), topic,
            sources.length, false, sources.map(sourceRow).join(''))).join('')
        : rows.map(sourceRow).join(''));
    }).join('');
}

function organizationStatus() {
  const { newCount, changedCount, warnings = [] } = ws.organization || {};
  const changes = [newCount && newCount + ' new', changedCount && changedCount + ' changed']
    .filter(Boolean).join(' · ');
  return (changes ? '<p class="hint">' + escape(changes) + '</p>' : '') +
    (warnings.length ? '<details class="scan-warnings"><summary>Folder warnings · ' +
      warnings.length + '</summary>' + warnings.map((warning) =>
        '<p class="hint">' + escape(warning) + '</p>').join('') + '</details>' : '');
}

function project() {
  const byId = new Map(ws.sources.map((s) => [s.id, s]));
  const current = ws.sources.filter((s) => !s.parked && s.status !== 'superseded');
  const prior = ws.sources.filter((s) => !s.parked && s.status === 'superseded');
  const parked = ws.sources.filter((s) => s.parked);
  const sourceRow = (s) => {
    const origin = byId.get(s.from);
    const detail = [s.topic !== s.scope && s.topic, s.kind, s.scope, origin && relations[s.relation] + ' ' + origin.title,
      s.references?.length && s.references.length + ' linked'];
    return btn(
      'source',
      icon(/^https?:/i.test(s.path) ? 'arrow' : 'Outputs') +
        '<span>' + escape(s.title) + '<em>' + escape(detail.filter(Boolean).join(' · ')) +
        '</em></span><small>' + escape(sourceState(s)) + '</small>',
      'line' + (s.status !== 'superseded' && needsCheck(s) ? ' changed' : ''),
      s.id,
    );
  };
  const collapsed = (label, items) => items.length
    ? '<details data-group="' + label + '"><summary>' + label + ' · ' + items.length + '</summary>' +
      items.map(sourceRow).join('') + '</details>'
    : '';
  const grouped = ws.organizedFolders?.length || current.some((s) => s.automatic);
  const sources = organizationStatus() +
    '<p class="hint">Files stay in place. Refresh to check for changes. Web links are never fetched.</p>' +
    (grouped ? sourceGroups(current, sourceRow) :
      current.sort((a, b) => Number(needsCheck(b)) - Number(needsCheck(a))).map(sourceRow).join('')) +
    collapsed('Superseded', prior) + collapsed('Parked', parked);
  const folders = [ws.folder, ...ws.folders].map(projectFolder).join('');
  const conversations = ws.conversations.map((a) => {
    const origin = a.source === 'local' ? 'Local Codex history' : a.source;
    const title = a.title || titleCase(a.tool) + ' · ' + a.threadId;
    const detail = [origin, a.folder, a.title && a.threadId].filter(Boolean).join(' · ');
    return btn('conversation', icon('Agents') + '<span>' + escape(title) + '<em>' +
      escape(detail) + '</em></span><time>' + date(a.lastSeen || a.firstSeen) + '</time>',
      'line', threadKey(a));
  });
  const historyRows = conversations.length > 10
    ? conversations.slice(0, 6).join('') + '<details data-group="older-chats"><summary>Earlier conversations · ' +
      (conversations.length - 6) + '</summary>' + conversations.slice(6).join('') + '</details>'
    : conversations.join('');
  return (
    '<section class="project"><div class="row heading"><h1>' + escape(ws.name) + '</h1>' +
    (ws.archived ? '<small>Archived</small>' : '<div class="actions">' +
      btn('catch-up', 'Catch me up', 'btn') + add('launch', 'Launch agent') + '</div>') +
    '</div><div class="project-grid"><div>' +
    group('Sources', suggestions(byId) + sources, ws.archived ? '' : add('track', 'Track source')) +
    group(
      'Conversation history',
      '<p class="hint">Read-only references. Recent messages need a matching local transcript.</p>' +
        (ws.recallFolders?.length ? '<p class="hint">' + recallHint + '</p>' : '') +
        (historyRows || '<p class="hint">' + (ws.recallFolders?.length
          ? 'No matching conversations found in the connected folders.'
          : 'Connect Codex history in Working folders to find previous chats.') + '</p>'),
      btn('page', 'Agents ' + icon('arrow'), 'link', 'Agents'),
    ) +
    '</div><aside>' +
    group(
      'Current note',
      ws.note
        ? '<p class="excerpt">' + escape(ws.note) + '</p>'
        : '<p class="hint">Keep an objective or a working assumption here.</p>',
      ws.archived ? '' : mini('note', 'pen', 'Edit current note'),
    ) +
    group(
      'Working folders',
      folders + (ws.archived ? '' : '<p class="hint">Auto-organize reads supported files in this folder and its subfolders. Turning it off keeps tracked sources.</p>' +
        '<p class="hint">Codex history connects local chats started in this exact folder. Agents can request excerpts.</p>'),
      ws.archived ? '' : btn('attach', icon('plus') + 'Attach folder', 'link'),
    ) +
    group(
      'Rex session',
      '<p class="hint">' + (ws.sessionId ? 'Linked · <code>' + escape(ws.sessionId) + '</code>' :
        'No session linked') + '</p>',
      ws.archived ? '' : btn('sessions', ws.sessionId ? 'Manage link' : 'Link session', 'link'),
    ) +
    group(
      'Decisions',
      ws.currentDecisions.slice(-3).reverse()
        .map((d) => decisionEntry(d, true)).join('') || '<p class="hint">No decisions recorded</p>',
      btn('page', 'Memory ' + icon('arrow'), 'link', 'Memory'),
    ) +
    (ws.archived ? '' : group('Session context',
      '<p class="hint">Automatic context is ' + (ws.autoContext ? 'on' : 'off') +
      '. Requires the SessionStart hook.</p>', btn('brief', 'Preview', 'link'))) +
    '</aside></div></section>'
  );
}
function trackSource(parent = '') {
  const options = Object.fromEntries(ws.sources.map((s) => [s.id, s.title + ' · ' + s.path]));
  modal(
    'Track a source',
    input('path', 'File path or web link', '', 'docs/requirements.md or https://…') +
      '<p class="hint">Use an absolute path for a linked folder. Tracking an existing source keeps its original details.</p>' +
      input('title', 'Title (optional)', '', 'Activation requirements', false) +
      input('kind', 'Kind (optional)', '', 'Shared original, meeting, analysis…', false) +
      '<p class="hint">For a shared source of truth, use “Shared original” and set its scope. RWS keeps the link without copying the page.</p>' +
      input('scope', 'Scope (optional)', '', 'Invited users', false) +
      (ws.sources.length
        ? select('from', 'Existing source', { '': 'No connection', ...options }, parent) +
          select('relation', 'Relationship to existing source', relations, parent ? 'derived' : 'related')
        : ''),
    (form) => {
      if (!form.from) delete form.relation;
      return mutate('source.track', Object.fromEntries(Object.entries(form).filter(([, v]) => v)));
    },
    'Track source',
  );
}
function editInputs(id) {
  const source = ws.sources.find((s) => s.id === id);
  if (!source) throw Error('Refresh the project before editing inputs.');
  const linked = new Set([id, source.from, ...(source.inputs || []).map((s) => s.id)]);
  const options = ws.sources
    .filter((s) => !linked.has(s.id) && !s.parked && s.status !== 'superseded')
    .map((s) => [s.id, s.title + ' · ' + s.path]);
  modal(
    'Manage inputs',
    '<p>' + escape(source.title) + '</p>' +
      (source.inputs || []).map((item) =>
        '<div class="row"><span>' + escape([item.title, item.section].filter(Boolean).join(' · ')) +
        '</span>' + folderButton('unlink', 'Unlink', item.id, 'link') + '</div>',
      ).join('') +
      (options.length
        ? select('from', 'Additional source', Object.fromEntries(options), options[0][0]) +
          input('section', 'Section (optional)', '', 'For example, pilot eligibility', false)
        : '<p class="hint">Track another source to add it as an input.</p>'),
    options.length ? (data) => mutate('source.input', { id, ...data }) : null,
    'Add input',
  );
  dialog.querySelector('form').dataset.source = id;
}
function threadLinks(source) {
  if (!source.threads?.length) return '';
  return '<h3>Linked messages</h3>' + source.threads.map(({ tool, threadId, turnId, role, at, relation }) => {
    const ref = JSON.stringify({ id: source.id, tool, threadId, turnId, relation });
    const label = [role === 'user' ? 'You' : titleCase(tool), titleCase(relation), date(at)]
      .filter(Boolean).join(' · ');
    return '<div class="actions">' + folderButton('openTurn',
      '<span>' + escape(label) + '<em>' + escape(threadId) + ' · ' + escape(turnId.slice(0, 8)) +
      '</em></span>' + icon('arrow'), ref, 'line') +
      (ws.archived ? '' : folderButton('unlinkTurn', 'Unlink', ref, 'link')) + '</div>';
  }).join('');
}
async function previewSource(id, citation) {
  const view = dialog.querySelector('.source-preview');
  if (!view) return;
  view.textContent = 'Reading source…';
  try {
    const file = await api('source.read', { id });
    if (!view.isConnected) return;
    const exact = citation && citation.sourceVersion === file.version;
    const lines = file.text.split(/\r\n?|\n/);
    if (exact) {
      const at = citation.line - 1;
      const mark = document.createElement('mark');
      mark.textContent = lines[at];
      view.replaceChildren(lines.slice(0, at).join('\n') + '\n', mark, '\n' + lines.slice(at + 1).join('\n'));
      mark.scrollIntoView({ block: 'center' });
    } else {
      view.textContent = (citation ? 'Citation changed. Showing the current file.\n\n' : '') +
        (file.text || 'Empty file');
    }
  } catch {
    view.textContent = 'Preview unavailable. Check the original file.';
  }
}
function showSource(id, citation) {
  const s = ws.sources.find((item) => item.id === id);
  if (!s) throw Error('Source unavailable. Refresh the project.');
  const origin = ws.sources.find((item) => item.id === s.from);
  const related = ws.sources.filter((item) => item.from === id);
  const reverse = { derived: 'Used by', supersedes: 'Replaced by', related: 'Related to' };
  const link = (label, item) =>
    folderButton('source', '<span>' + escape(item.title) + '</span><small>' + escape(label) +
      '</small>' + icon('arrow'), item.id, 'line');
  const missingOrigin = s.changedInputs?.some((key) => {
    const source = ws.sources.find((item) => item.id === key);
    return !source || source.freshness === 'missing';
  });
  const linkInput = (label, item) =>
    link((s.changedInputs?.includes(item.id) ? 'Check · ' : '') + label, item);
  const refs = new Map((s.references || []).map((item) => [item.id, item]));
  for (const item of s.reviewInputs || []) refs.set(item.id, item);
  const mentions = ws.sources.filter((item) => item.references?.some((ref) => ref.id === id));
  const inferred = refs.size || mentions.length
    ? '<h3>File references</h3>' +
      [...refs.values()].map((item) => link(s.reviewInputs?.some((input) => input.id === item.id)
        ? 'Check reference' : 'References', item)).join('') +
      mentions.map((item) => link('Referenced by', item)).join('')
    : '';
  const canReview =
    !ws.archived && !s.delivered && s.status !== 'superseded' && s.freshness !== 'missing' &&
    !missingOrigin && needsCheck(s);
  modal(
    s.title,
    '<p class="hint">' + escape([s.automatic && 'Auto-organized', s.category, s.topic !== s.scope && s.topic,
      s.kind, s.scope, sourceState(s)].filter(Boolean).join(' · ')) +
      '</p><p>' + (/^https?:\/\//i.test(s.path)
        ? '<a href="' + escape(s.path) + '" target="_blank" rel="noreferrer">' + escape(s.path) + '</a>'
        : escape(s.path)) + '</p>' +
      (/\.(md|markdown|txt|mdx|rst|adoc)$/i.test(s.path) && !/^https?:/i.test(s.path)
        ? '<div class="source-preview brief">' +
          folderButton('previewSource', 'Read source', id, 'link') + '</div>'
        : '') +
      (s.delivered
        ? '<p class="hint">Already shared. Return to draft to check for changes before reuse.</p>'
        : missingOrigin
        ? '<p>Restore the original source before reviewing this item.</p>'
        : s.affected
          ? '<p>Check the inputs marked below before reusing this item.</p>'
          : '') +
      (origin ? linkInput(relations[s.relation], origin) : '') +
      (s.inputs || []).map((item) => linkInput(item.section || 'Input', item)).join('') +
      (s.related || []).map((item) => link('Related to', item)).join('') +
      related.map((item) => link(reverse[item.relation], item)).join('') +
      ws.sources.filter((item) => item.inputs?.some((input) => input.id === id))
        .map((item) => link('Used by', item)).join('') +
      inferred +
      threadLinks(s) +
      (ws.archived || s.parked || s.status === 'superseded' ? '' : '<p class="actions source-actions">' +
        (s.delivered ? '' : folderButton('inputs', 'Manage inputs', id, 'link')) +
        folderButton('delivery', s.delivered ? 'Return to draft' : 'Mark delivered', id, 'link') +
        '</p>') +
      (ws.archived ? '' : '<p class="actions source-actions">' +
        folderButton('track', 'Track related source', s.id, 'link') +
        folderButton('park', s.parked ? 'Restore to project' : 'Park in history', s.id, 'link') +
        '</p>') +
      (canReview ? '<p class="hint">Marking this as reviewed updates the comparison for this item only. Files stay untouched.</p>' : ''),
    canReview ? () => mutate('source.ack', { id, version: s.version }) : null,
    'Mark reviewed',
  );
  if (citation) previewSource(id, citation);
}
function content() {
  if (!ws)
    return (
      '<div class="welcome"><div class="art"><div></div><div></div><div></div></div><h1>Your first workspace</h1><p>Choose a project folder to keep tasks, decisions and agent reviews together. Your project files stay in place.</p><div class="actions">' +
      add('new', 'New workspace') +
      btn('import', icon('import') + 'Import from Herdr', 'btn') +
      '</div></div>'
    );
  const heading = (actions) =>
    '<div class="row heading"><h1>' + page + '</h1><div class="actions">' + actions + '</div></div>';
  if (page === 'Project') return project();
  if (page === 'Tasks') return tasks();
  if (page === 'Reviews')
    return (
      heading(
        btn('start', 'Sketch', 'btn', 'sketch') +
          btn('start', 'Ask', 'btn', 'ask') +
          add('start', 'New review', 'review'),
      ) +
      (ws.reviews.length
        ? ws.reviews
            .slice()
            .reverse()
            .map((r) =>
              btn(
                'review',
                icon(r.type === 'sketch' ? 'pen' : 'Reviews') +
                  '<span>' +
                  escape(r.title) +
                  '</span><small>' +
                  escape(r.type) +
                  '</small><small>' +
                  escape(r.status) +
                  '</small><time>' +
                  date(r.updatedAt) +
                  '</time>',
                'line',
                r.id,
              ),
            )
            .join('')
        : empty('Start a review', 'Pin comments to a text file, ask a question or sketch a change.'))
    );
  if (page === 'Memory')
    return (
      heading(btn('note', icon('pen') + 'Edit note', 'btn') + add('decision', 'Decision')) +
      group(
        'Current note',
        '<p class="prose">' +
          escape(ws.note || 'Add a note to give your next session context.') +
          '</p>',
      ) +
      group(
        'Decisions',
        ws.decisions
          .slice()
          .reverse()
          .map((d) => decisionEntry(d))
          .join('') || '<p class="hint">No decisions recorded</p>',
      ) +
      (ws.instructions
        ? group('Imported instructions', '<p class="prose">' + escape(ws.instructions) + '</p>')
        : '')
    );
  if (page === 'Outputs')
    return (
      heading(
        (status.apiRevision >= 64
          ? btn('browse', 'Browse in Rex', 'btn') + btn('file', 'View in Rex', 'btn')
          : '') + add('artifact', 'Save file'),
      ) +
      (ws.artifacts.length
        ? ws.artifacts
            .slice()
            .reverse()
            .map(
              (a) =>
                '<div class="line">' +
                icon('Outputs') +
                '<span>' +
                escape(a.title) +
                '</span>' +
                btn('artifactReview', 'Review', 'btn', a.id) +
                btn('download', 'Download', 'btn', a.id) +
                '</div>',
            )
            .join('')
        : empty(
            'No saved files',
            'Save a copy of a file from this project to review or download later.',
          ))
    );
  if (page === 'Agents')
    return (
      heading(add('launch', 'Launch agent')) +
      (ws.lastLaunch
        ? '<p class="hint">Last launched · ' +
          escape(ws.lastLaunch.tool) +
          ' · ' +
          date(ws.lastLaunch.at) +
          '</p>'
        : '') +
      (ws.agents.length
        ? ws.agents
            .slice()
            .reverse()
            .map((a) =>
              btn(
                'agent',
                icon('Agents') +
                  '<span>' +
                  escape(titleCase(a.tool)) +
                  ' · ' +
                  escape(a.threadId) +
                  '</span><time>' +
                  date(a.registeredAt) +
                  '</time>' +
                  icon('arrow'),
                'line',
                a.id,
              ),
            )
            .join('')
        : empty(
            'No registered agents',
            'Launch Claude Code or Codex in Rex. To connect conversations, enable the optional SessionStart hooks using <code>node integrations/setup.mjs</code>.',
          )) +
      (ws.source?.sessions?.length
        ? group(
            'Herdr session history',
            ws.source.sessions
              .map((a) =>
                btn(
                  'history',
                  '<span>' +
                    escape(a.tool || 'Claude') +
                    ' · ' +
                    escape(a.session) +
                    '</span><time>' +
                    date(a.firstSeen) +
                    '</time>',
                  'line',
                  a.session,
                ),
              )
              .join(''),
          )
        : '')
    );
}

function draw() {
  const sameProject = page === 'Project' && ws && view.dataset.project === selected;
  const scroll = sameProject ? view.scrollTop : 0;
  const groups = new Map(sameProject
    ? [...view.querySelectorAll('details[data-group]')].map((d) => [d.dataset.group, d.open])
    : []);
  view.dataset.project = page === 'Project' && ws ? selected : '';
  shell();
  const expanded = view.querySelector('.suggestions[open]')?.dataset.project === selected;
  view.scrollTop = 0;
  const item = ws?.reviews.find((r) => r.id === review);
  view.replaceChildren();
  view.className = item ? 'review-page' : '';
  sessionStorage.review = item?.id || '';
  if (!item) {
    view.innerHTML = content();
    const disclosure = view.querySelector('.suggestions');
    if (disclosure) {
      disclosure.dataset.project = selected;
      disclosure.open = expanded;
    }
    for (const group of view.querySelectorAll('details[data-group]')) {
      if (groups.has(group.dataset.group)) group.open = groups.get(group.dataset.group);
    }
    view.scrollTop = scroll;
    return;
  }
  const original = ws.id;
  renderReview(view, item, {
    ws,
    toast,
    act: (action, data) => api(action, data, original),
    refresh: () => reload().catch(problem),
    back: () => navigate('Reviews').catch(problem),
  });
}
// A background refresh must never replace a draft or a newer navigation.
window.addEventListener('focus', async () => {
  const project = ws;
  const request = navigation;
  const current = () => request === navigation && project === ws && page === 'Project' &&
    !dialog.open && !document.hidden && !menu && !ws?.archived &&
    (ws?.organizedFolders?.length || ws?.recallFolders?.length);
  if (!current()) return;
  try {
    const result = await api('project');
    if (!current()) return;
    ws = result;
    draw();
  } catch (error) {
    if (current()) problem(error);
  }
});
// Commit the selection and its data together. A slow folder check must never
// replace a newer workspace, even when the user switches away and back.
async function reload(next = page, item = review, target = selected) {
  const request = ++navigation;
  const list = await api('list');
  if (request !== navigation) return false;
  if (!list.some((r) => r.id === target)) target = list.find((r) => !r.archived)?.id;
  const result = target ? await api(next === 'Project' ? 'project' : 'get', {}, target) : null;
  if (request !== navigation) return false;
  if ((selected !== target || next !== page) && dialog.open) dialog.close();
  rows = list;
  selected = target;
  page = next;
  review = item;
  ws = result;
  sessionStorage.selected = selected || '';
  draw();
  return true;
}
async function navigate(next = 'Project', item = null, target = selected) {
  menu = false;
  if (dialog.open) dialog.close();
  return reload(next, item, target);
}
async function mutate(action, data) {
  const request = navigation;
  await api(action, data);
  if (request === navigation) return reload();
}
function editTask(t, status) {
  modal(
    t ? 'Edit task' : 'New task',
    input('title', 'Title', t?.title, 'What needs to happen?') +
      area('detail', 'Details', t?.detail, 4) +
      select('status', 'Status', stages, t?.status || status),
    (data) => mutate(t ? 'task.edit' : 'task.add', { ...data, id: t?.id }),
    t ? 'Save' : 'Create task',
  );
}
function start(type, artifactId) {
  const labels = { sketch: 'New sketch', ask: 'Ask a question', review: 'New review' };
  const recipient = select('agentId', 'Feedback for', {
    '': 'Copy feedback manually',
    ...Object.fromEntries(ws.agents.map((a) => [a.id, a.tool + ' · ' + a.threadId.slice(0, 12)])),
  });
  modal(
    labels[type],
    (type === 'ask'
      ? area('question', 'Question')
      : type === 'sketch'
        ? input('title', 'Sketch title')
        : artifactId
          ? '<p>Review a snapshot of ' +
            escape(ws.artifacts.find((x) => x.id === artifactId).title) +
            '</p>'
          : input('path', 'Project file', '', 'docs/plan.md')) + recipient,
    async (data) => {
      const result = await api('review.start', {
        type,
        artifactId,
        ...data,
        agentId: data.agentId || null,
      });
      await navigate('Reviews', result.reviews.at(-1).id);
    },
    'Open',
  );
}
function search() {
  modal(
    'Search this workspace',
    input('q', 'Search', '', 'Sources, conversations, tasks, reviews and notes', false) +
      '<div class="matches"></div>',
  );
  const field = dialog.querySelector('input'),
    results = dialog.querySelector('.matches');
  let n = 0;
  field.oninput = async () => {
    const v = ++n;
    try {
      const hits = await api('search', { query: field.value });
      if (n !== v) return;
      results.innerHTML =
        hits
          .slice(0, 50)
          .map((h) =>
            btn(
              'hit',
              '<small>' +
                escape(h.kind) +
                '</small><span>' +
                escape(h.title) +
                '<em>' +
                escape(h.detail) +
                '</em></span>',
              'line',
              h.kind + ':' + h.id,
              'type="button"',
            ),
          )
          .join('') || '<p>No matches.</p>';
    } catch (e) {
      problem(e);
    }
  };
  field.oninput();
}
function linkTurn(ref) {
  const sources = ws.sources.filter((s) => !s.parked && s.status === 'current');
  if (!sources.length) throw Error('Track a source in this project first.');
  modal(
    'Link message to source',
    '<p class="hint">Only the reference is saved. The message stays in the local transcript.</p>' +
      select('id', 'Source', Object.fromEntries(sources.map((s) => [s.id, s.title + ' · ' + s.path])), sources[0].id) +
      select('relation', 'This message', {
        informed: 'Informed the source', produced: 'Produced the source', reviewed: 'Reviewed the source',
      }, 'informed'),
    (data) => mutate('source.thread', { ...ref, ...data }),
    'Link message',
  );
}
async function agentView(id, screen = false, history = false, anchor = '') {
  const conversation = history && page === 'Project' &&
    ws.conversations.find((item) => threadKey(item) === id);
  if (anchor && !conversation) throw Error('Linked conversation unavailable.');
  const old = history && !conversation && ws.source?.sessions?.find((a) => a.session === id);
  const agent = history
    ? conversation || (old && { tool: old.tool || 'claude', threadId: id })
    : ws.agents.find((a) => a.id === id);
  if (!agent) throw Error('Conversation unavailable.');
  modal(
    agent.title || titleCase(agent.tool) + ' · ' + agent.threadId.slice(0, 8),
    (history
      ? '<p>' + (conversation?.source === 'local' ? 'Local Codex' : conversation ? 'Project' : 'Herdr') +
        ' history · Read only</p>' +
        (conversation?.source === 'local' ? '<p class="hint">' + escape(conversation.folder) +
          ' · ' + escape(conversation.threadId) + '</p>' : '')
      : '<div class="actions">' +
        btn('agent', 'Transcript', 'btn', id, 'type="button"') +
        btn('screen', 'Terminal', 'btn', id, 'type="button"') +
        '</div>') +
      (screen ? '' : input('filter', 'Find in conversation', '', 'Filter recent messages', false)) +
      '<article class="turns">Loading…</article>' +
      (history
        ? ''
        : area('text', 'Message draft', '', 3) +
          '<p class="hint">Check the draft in Rex, then press Return to send.</p>'),
    history
      ? null
      : async (data) => {
          await api('agent.draft', { id, text: data.text });
          toast('Pasted. Check the draft in Rex.');
        },
    'Paste draft',
  );
  const el = dialog.querySelector('.turns');
  try {
    const v = conversation
      ? await api('conversation.read', { tool: agent.tool, threadId: agent.threadId })
      : await api(history ? 'history.read' : screen ? 'agent.capture' : 'agent.transcript', { id });
    if (anchor && v.filter((t) => t.turnId === anchor).length !== 1) {
      el.textContent = 'Linked message unavailable in the recent local transcript.';
      return;
    }
    el.innerHTML = screen
      ? '<pre>' + escape(v) + '</pre>'
      : v
          .map(
            (t) =>
              (anchor && t.turnId === anchor ? '<div class="linked-turn"><small>Linked message</small> ' : '<div>') +
              '<b>' +
              escape(t.role === 'user' ? 'You' : agent.tool) +
              '</b>' +
              (conversation && !ws.archived && t.turnId
                ? folderButton('linkTurn', 'Link to source', JSON.stringify({
                    tool: agent.tool, threadId: agent.threadId, turnId: t.turnId,
                  }), 'link')
                : '') +
              '<p class="prose">' +
              escape(t.text) +
              '</p></div>',
          )
          .join('') || 'No local conversation turns yet.';
    const filter = el.closest('dialog')?.querySelector('input[name=filter]');
    if (filter)
      filter.oninput = () => {
        for (const turn of el.children)
          turn.hidden = !turn.querySelector('p').textContent.toLowerCase().includes(filter.value.toLowerCase());
      };
    if (anchor) el.querySelector('.linked-turn').scrollIntoView({ block: 'start' });
    else el.scrollTop = el.scrollHeight;
  } catch (e) {
    el.textContent = (anchor ? 'Linked message unavailable. ' : '') + e.message;
  }
}
function folderButton(cmd, label, id = '', cls = 'btn') {
  return btn(cmd, label, cls, id, 'type="button"');
}
function folderField() {
  return (
    '<div class="folderField">' +
    input('folder', 'Existing folder', '', '~/Projects/app') +
    folderButton('pickFolder', icon('folder') + 'Browse…') +
    '</div><section class="folders" hidden></section>'
  );
}

async function folderPicker(path) {
  const box = dialog.querySelector('.folders');
  const form = box.closest('form');
  const request = String(Number(box.dataset.request || 0) + 1);
  box.dataset.request = request;
  dialog.querySelector('.error').textContent = '';
  const dir = await api('folder.list', { path });
  if (!box.isConnected || !dialog.open || box.dataset.request !== request) return;
  box.innerHTML =
    '<div class="folderBar">' +
    (dir.parent ? folderButton('goFolder', '↑ Up', dir.parent, 'link') : '') +
    folderButton('goFolder', 'Home', dir.home, 'link') +
    (dir.home !== dir.projects ? folderButton('goFolder', 'Projects', dir.projects, 'link') : '') +
    folderButton('hideFolder', 'Close picker', '', 'link') +
    '</div>' +
    '<p class="location">' +
    escape(dir.path) +
    '</p><div class="folderList">' +
    (dir.entries
      .map((e) =>
        folderButton(
          'goFolder',
          icon('folder') + '<span>' + escape(e.name) + '</span><span aria-hidden="true">›</span>',
          (dir.path === '/' ? '' : dir.path) + '/' + e.name,
          'folderRow',
        ),
      )
      .join('') || '<p>No subfolders</p>') +
    (dir.truncated ? '<p>First 1,500 shown. Enter a full path for other folders.</p>' : '') +
    '</div>' +
    folderButton('useFolder', 'Use this folder', dir.path, 'btn primary');
  box.hidden = false;
  form.querySelector('[type=submit]').disabled = true;
  box.querySelector('.folderRow, [data-cmd=useFolder]').focus();
}
function endPicker(path) {
  const box = dialog.querySelector('.folders');
  const form = box.closest('form');
  box.hidden = true;
  box.dataset.request = String(Number(box.dataset.request || 0) + 1);
  form.querySelector('[type=submit]').disabled = false;
  const folder = form.elements.folder;
  if (path) {
    folder.value = path;
    const name = form.elements.namedItem('name');
    if (name && (!name.value || name.value === name.dataset.suggestion)) {
      name.value = name.dataset.suggestion = path.split('/').pop();
    }
  }
  dialog.querySelector('.error').textContent = '';
  folder.focus();
}
async function catchUp() {
  const project = ws;
  const config = await api('catch-up.config', {}, project.id);
  if (project !== ws || dialog.open) return;
  const names = Object.fromEntries(Object.entries(config.engines).map(([id, engine]) =>
    [id, engine.label + (engine.installed ? '' : ' · Not found')]));
  const drafts = { ...config.models };
  const options = () => {
    const { tool, mode, model } = dialog.querySelector('form').elements;
    return { tool: tool.value, mode: mode.value, model: model.disabled ? '' : model.value.trim() };
  };
  modal('Catch me up',
    input('focus', 'Focus for this session (optional)', '', 'Weekend coverage, launch risks…', false) +
    select('tool', 'Engine', names, config.tool) +
    input('model', 'Model (optional)', '', '', false) +
    '<p class="hint" id="engine-note"></p>' +
    select('mode', 'What do you need?', { review: 'Review and propose updates', brief: 'Brief me only' }, config.mode) +
    '<p id="review-note"></p>' +
    '<p class="hint">The selected engine receives workspace records and uses its own account. ' +
    (project.recallFolders?.length
      ? 'Includes excerpts from connected Codex history.'
      : 'No thread excerpts. Connect Codex history in Working folders to include earlier chats.') +
    ' Shared links stay unverified.</p>' +
    '<button type="button" class="link" id="save-review">Save as workspace default</button>' +
    '<span class="hint" role="status" id="saved-review"></span>',
    async ({ focus }) => {
      if (project !== ws) throw Error('Project changed. Reopen the review.');
      await mutate('rex.catch-up', { ...options(), focus });
      toast('Continue in the Catch me up tab in Rex.');
    }, 'Start review in Rex');
  const form = dialog.querySelector('form');
  const { tool, model, mode } = form.elements;
  const save = form.querySelector('#save-review');
  const status = form.querySelector('#saved-review');
  function updateEngine() {
    const engine = config.engines[tool.value];
    model.closest('label').hidden = model.disabled = !engine.modelFlag;
    model.placeholder = (tool.value === 'codex' && project.agentModels?.review) || engine.label + ' default';
    model.value = drafts[tool.value] || '';
    form.querySelector('#engine-note').textContent = !engine.installed
      ? engine.label + ' CLI was not found. Install it or choose another engine.'
      : !engine.modelFlag ? 'Uses the model configured in OpenCode.'
      : 'Leave blank to use ' + model.placeholder + '. Changes apply to this launch unless saved.';
    form.querySelector('[type=submit]').disabled = !engine.installed;
  }
  function updateMode() {
    form.querySelector('#review-note').textContent = mode.value === 'brief'
      ? 'Ask for an update and open questions. Skip edit proposals.'
      : 'Review proposed changes to your local note, tasks and decisions before saving.';
  }
  tool.onchange = updateEngine;
  mode.onchange = updateMode;
  model.oninput = () => { drafts[tool.value] = model.value; };
  form.oninput = () => { status.textContent = ''; };
  save.onclick = async () => {
    save.disabled = true;
    try {
      const data = options();
      await api('catch-up.set', data, project.id);
      if (JSON.stringify(data) === JSON.stringify(options())) status.textContent = ' Saved';
    } catch (e) { problem(e); }
    finally { save.disabled = false; }
  };
  updateEngine();
  updateMode();
}
function launchAgent() {
  const roles = { '': 'No role', research: 'Research', product: 'Product', developer: 'Developer', review: 'Review' };
  for (const role of Object.keys(ws.agentModels || {})) roles[role] ??= role;
  modal(
    'Launch agent',
    select('tool', 'Tool', { codex: 'Codex', claude: 'Claude Code', pi: 'Pi', opencode: 'OpenCode' }, 'claude') +
      select('folder', 'Working folder',
        Object.fromEntries([ws.folder, ...(ws.folders || [])].map((folder) => [folder, folder])),
        ws.folder) +
      '<fieldset class="codex-options" hidden disabled>' + select('role', 'Role (optional)', roles, '') +
      '<div hidden><label>Model for this role<input name="model" list="codex-models" placeholder="Codex default"></label>' +
      '<datalist id="codex-models">' +
      ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.3-astra']
        .map((model) => '<option value="' + model + '"></option>').join('') +
      '</datalist><p class="hint">Saved for this role in this workspace when you launch. Clear the field to use your Codex default.</p></div></fieldset>',
    async ({ tool, folder, role, model }) => {
      const project = ws;
      if (role && model.trim() !== (project.agentModels?.[role] || '')) {
        await api('model.set', { role, model: model.trim() }, project.id);
        project.agentModels = { ...project.agentModels, [role]: model.trim() };
      }
      if (project !== ws) return;
      await mutate('rex.launch', { tool, folder, role: role || undefined });
      toast('Rex created the agent tab. Check it for sign-in or startup errors.');
    },
    'Launch in Rex',
  );
  const { tool, role, model } = dialog.querySelector('form').elements;
  const fieldset = role.closest('fieldset');
  tool.onchange = () => { fieldset.disabled = fieldset.hidden = tool.value !== 'codex'; };
  role.onchange = () => {
    fieldset.querySelector('div').hidden = !role.value;
    model.value = ws.agentModels?.[role.value] || '';
  };
}
async function handle(cmd, id) {
  menu = false;
  nav.classList.remove('shown');
  switch (cmd) {
    case 'pickFolder':
      return folderPicker();
    case 'goFolder':
      return folderPicker(id);
    case 'useFolder':
      return endPicker(id);
    case 'hideFolder':
      return endPicker();
    case 'menu':
      menu = true;
      nav.classList.add('shown');
      break;
    case 'close':
      dialog.close();
      break;
    case 'refresh':
      status = await api('status');
      return reload();
    case 'new':
      return modal(
        'New workspace',
        input('name', 'Workspace name', '', 'Project name') + folderField() +
          '<label class="organize-option"><input type="checkbox" name="organize">Auto-organize this folder</label>' +
          '<p class="hint">Read and group supported files in this folder and its subfolders. Sharing a startup brief with agents is a separate setting.</p>' +
          '<label class="organize-option"><input type="checkbox" name="recall">Connect Codex history</label>' +
          '<p class="hint">Find local chats started in this exact folder. ' + recallHint + '</p>',
        async ({ organize, recall, ...data }) => {
          const created = await api('create', data);
          const errors = [];
          for (const [action, enabled] of [['organize.set', organize], ['recall.set', recall]]) {
            if (!enabled) continue;
            try {
              await api(action, { folder: created.folder, enabled: true }, created.id);
            } catch (error) {
              errors.push(error.message);
            }
          }
          await navigate('Project', null, created.id);
          if (errors.length) toast('Workspace created. Check folder settings. ' + errors.join(' '));
        },
        'Create workspace',
      );
    case 'settings':
      return modal(
        'Workspace settings',
        input('name', 'Workspace name', ws.name) +
          '<p class="hint">' +
          escape(ws.folder) +
          '</p>' +
          btn(
            ws.archived ? 'restore' : 'archive',
            ws.archived ? 'Restore workspace' : 'Archive workspace',
            'btn',
            '',
            'type="button"',
          ),
        (data) => mutate('rename', data),
      );
    case 'archive':
    case 'restore':
      await api('archive', { archived: cmd === 'archive' });
      return navigate('Project', null, cmd === 'archive' ? null : selected);
    case 'archived':
      rows = await api('list');
      return modal(
        'Archive',
        rows
          .filter((w) => w.archived)
          .map((w) =>
            btn(
              'choose',
              icon('archive') + '<span>' + escape(w.name) + '</span>Open',
              'line',
              w.id,
              'type="button"',
            ),
          )
          .join('') || '<p>No archived workspaces.</p>',
      );
    case 'choose':
      return navigate('Project', null, id);
    case 'page':
      return navigate(id);
    case 'mode':
      mode = id;
      return draw();
    case 'search':
      return search();
    case 'hit': {
      const [kind, ...segments] = id.split(':');
      const key = segments.join(':');
      dialog.close();
      if (kind === 'source' || kind === 'conversation') {
        if (await navigate('Project')) return handle(kind, key);
        return;
      }
      if (kind === 'task') return handle('edit', key);
      if (kind === 'session') return agentView(key, false, true);
      if (kind === 'agent' && ws.agents.some((a) => a.id === key)) return agentView(key);
      if (kind === 'review') return navigate('Reviews', key);
      return navigate({ agent: 'Agents', artifact: 'Outputs', session: 'Agents' }[kind] || 'Memory');
    }
    case 'edit':
      return editTask(ws.tasks.find((t) => t.id === id));
    case 'toggle':
      return mutate('task.edit', {
        id,
        status: ws.tasks.find((t) => t.id === id).status === 'done' ? 'todo' : 'done',
      });
    case 'task':
      return editTask(null, id);
    case 'note':
      return modal('Current note', area('text', 'Project context', ws.note, 11), (data) =>
        mutate('note.set', { ...data, previous: ws.note }),
      );
    case 'decision':
      return modal(
        'Record a decision',
        area('text', 'What did you decide and why?') +
          input('scope', 'Applies to (optional)', '', 'Pilot cohort', false) +
          (ws.currentDecisions.length ? select('replaces', 'Replaces', {
            '': 'Keep existing decisions',
            ...Object.fromEntries(ws.currentDecisions.map((d) => [d.id, [d.scope, d.text].filter(Boolean).join(' · ')])),
          }, '') : ''),
        (data) => mutate('decision.add', data),
        'Record',
      );
    case 'source':
      return showSource(id);
    case 'previewSource':
      return previewSource(id);
    case 'passage': {
      const d = ws.decisions.find((item) => item.id === id);
      if (d && (page === 'Project' || await navigate('Project'))) return showSource(d.sourceId, d);
      break;
    }
    case 'inputs':
      return editInputs(id);
    case 'unlink': {
      const form = dialog.querySelector('form');
      if (await mutate('source.input', { id: form.dataset.source, from: id, unlink: true }) &&
          form.isConnected) dialog.close();
      break;
    }
    case 'delivery': {
      const source = ws.sources.find((s) => s.id === id);
      if (await mutate('source.delivery', { id, delivered: !source.delivered })) dialog.close();
      break;
    }
    case 'citation':
      if (id === 'note') return navigate('Memory');
      if (page === 'Project' || await navigate('Project')) return showSource(id);
      break;
    case 'consider':
      return considerDecision(id);
    case 'ignoreDecision':
      if (await mutate('decision.resolve', { id, choice: 'dismiss' })) dialog.close();
      break;
    case 'compare':
      return compareSources(id);
    case 'brief':
      return previewBrief();
    case 'sessions':
      return manageSessions();
    case 'park': {
      const source = ws.sources.find((s) => s.id === id);
      if (await mutate('source.park', { id, parked: !source.parked })) dialog.close();
      break;
    }
    case 'track':
      return trackSource(id);
    case 'attach':
      return modal('Attach folder', folderField(),
        ({ folder }) => mutate('folder.attach', { path: folder }), 'Attach');
    case 'organize': {
      const enabled = !ws.organizedFolders?.includes(id);
      if (await mutate('organize.set', { folder: id, enabled }))
        toast(enabled ? 'Auto-organize is on for this folder.' : 'Discovery stopped. Tracked sources stay in the project.');
      break;
    }
    case 'recall': {
      const enabled = !ws.recallFolders?.includes(id);
      if (await mutate('recall.set', { folder: id, enabled }))
        toast(enabled ? 'Connected Codex history for this folder.' : 'Disconnected local Codex history for this folder.');
      break;
    }
    case 'detach':
      return modal('Detach folder',
        '<p>' + escape(id) + '</p><p>Files stay in place. Tracked files may become unavailable.</p>',
        () => mutate('folder.detach', { path: id }), 'Detach');
    case 'conversation':
      return agentView(id, false, true);
    case 'linkTurn':
      return linkTurn(JSON.parse(id));
    case 'openTurn': {
      const ref = JSON.parse(id);
      return agentView(threadKey(ref), false, true, ref.turnId);
    }
    case 'unlinkTurn': {
      const ref = JSON.parse(id);
      if (await mutate('source.thread', { ...ref, unlink: true })) dialog.close();
      break;
    }
    case 'artifact':
      return modal('Save a copy', input('path', 'Project file', '', 'docs/plan.md'), (data) =>
        mutate('artifact.add', data),
      );
    case 'download': {
      const url = URL.createObjectURL(await api('artifact.download', { id })),
        link = document.createElement('a');
      link.href = url;
      link.download = ws.artifacts
        .find((a) => a.id === id)
        .path.split('/')
        .at(-1);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      break;
    }
    case 'start':
      return start(id);
    case 'artifactReview':
      return start('review', id);
    case 'review':
      return navigate('Reviews', id);
    case 'import': {
      const items = await api('import.preview');
      return modal(
        'Import from Herdr',
        '<p>Copy one workspace, including tasks, project memory and local files. Herdr stays unchanged.</p>' +
          (items
            .map((r) =>
              btn(
                r.available && r.kind !== 'standalone' ? 'copy' : 'remap',
                '<span>' +
                  escape(r.name) +
                  '<em>' +
                  escape(r.folder) +
                  '</em></span><small>' +
                  (r.kind === 'throwaway'
                    ? 'Unavailable'
                    : !r.available || r.kind === 'standalone'
                      ? 'Choose folder'
                      : r.archived
                        ? 'Archived'
                        : 'Import') +
                  '</small>',
                'line',
                r.id,
                'type="button" ' + (r.kind === 'throwaway' ? 'disabled' : ''),
              ),
            )
            .join('') || '<p>No saved Herdr workspaces found.</p>'),
      );
    }
    case 'remap':
      return modal(
        'Choose a project folder',
        '<p>Choose the new location of this project, or a folder to associate with standalone work. Missing files will be skipped.</p>' +
          folderField(),
        (data) => copyWorkspace(id, data),
        'Import',
      );
    case 'copy':
      return copyWorkspace(id, {});
    case 'open':
      await mutate('rex.open');
      toast('Session available in the Rex sidebar.');
      break;
    case 'browse':
      await api('rex.browse');
      toast('Project browser opened in Rex.');
      break;
    case 'file':
      return modal(
        'View in Rex',
        input('path', 'Project file', '', 'README.md'),
        async (data) => {
          await api('rex.view', data);
          toast('Viewer opened in Rex.');
        },
        'View file',
      );
    case 'catch-up':
      return catchUp();
    case 'launch':
      return launchAgent();
    case 'history':
      return agentView(id, false, true);
    case 'agent':
    case 'screen':
      return agentView(id, cmd === 'screen');
  }
}
async function copyWorkspace(id, data) {
  const imported = await api('import.copy', data, id);
  if (!(await navigate('Project', null, imported.id))) return;
  const warn = imported.importWarnings || [];
  if (warn.length) modal('Import notes', warn.map((w) => '<p>' + escape(w) + '</p>').join(''));
  else
    toast(imported.archived ? 'Copied to Archive. Choose Restore to activate.' : 'Workspace available');
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-cmd]');
  if (!b || b.disabled) return;
  e.preventDefault();
  if (b.dataset.cmd === 'menu' && menu) {
    menu = false;
    nav.classList.remove('shown');
    return;
  }
  b.disabled = true;
  try {
    await handle(b.dataset.cmd, b.dataset.id);
  } catch (err) {
    problem(err);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.task)
    mutate('task.edit', { id: e.target.dataset.task, status: e.target.value }).catch(problem);
});
dialog.addEventListener('cancel', (e) => {
  if (dialog.querySelector('.folders:not([hidden])')) {
    e.preventDefault();
    endPicker();
  }
});
document.addEventListener('keydown', (e) => {
  if (!dialog.open && (e.ctrlKey || e.metaKey) && e.key === 'k' && ws) {
    e.preventDefault();
    search();
  }
  if (e.key === 'Escape' && menu) {
    menu = false;
    nav.classList.remove('shown');
  }
});
try {
  if (!hash.has('id') && sessionStorage.review) {
    review = sessionStorage.review;
    page = 'Reviews';
  }
  await reload();
  status = await api('status');
  if (page === 'Outputs') draw();
  else shell();
} catch (e) {
  view.innerHTML =
    '<div class="empty"><h2>Unable to open workspace</h2><p>' + escape(e.message) + '</p></div>';
}
