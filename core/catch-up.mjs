import { currentDecisions, decisionSuggestions, resolveDecision } from './decisions.mjs';
import { checkCitations, decisionDocs, evidence } from './insights.mjs';
import { recall } from './recall.mjs';
import { digest } from './reading.mjs';
import { sourceList } from './sources.mjs';
import { editRecord, update } from './store.mjs';

const revision = ws => digest(JSON.stringify([ws.id, ws.note, ws.tasks, ws.decisions]));
const documents = ws => decisionDocs(ws, evidence(ws).docs);
const save = 'After approval only, pipe a JSON object to rws catch-up . --apply. Include revision and only changed fields. note is the complete replacement text. tasks is a list of {id?, title?, detail?, status?} with existing IDs for edits, title for additions, status todo/doing/waiting/done. decisions is a list with either {candidate, scope?, replaces?} using a candidate ID or {text, scope?, replaces?} for a confirmed decision with evidence in its text. Use the earlier decision ID for replaces. Omit unchanged items.';

export function focusText(value = '') {
  if (typeof value !== 'string' || value.length > 240 || /[\x00-\x1f\x7f]/.test(value))
    throw Error('Choose one short topic, up to 240 characters.');
  return value.trim();
}

export function catchUp(ws, briefOnly = false, topic = process.env.RWS_CATCH_UP_FOCUS) {
  if (ws.archived) throw Error('Restore this workspace first');
  const focus = focusText(topic);
  const version = revision(ws);
  checkCitations(ws);
  const sources = sourceList(ws).filter(s => !s.parked && !s.delivered && s.status === 'current');
  const linked = !!ws.recallFolders?.length;
  let excerpts = [];
  const warnings = [...(ws.organization?.warnings ?? [])];
  if (linked) {
    try {
      excerpts = recall(ws, focus, process.env.CODEX_THREAD_ID);
    } catch { warnings.push('Connected Codex history could not be read.'); }
  }
  if (!excerpts.length) warnings.push(!linked ? 'Codex folder history is off.' :
    focus ? 'No matching history excerpts for this topic.' : 'No prior excerpts available.');
  const represented = new Set(excerpts.map(e => e.threadId)).size;
  const connected = (ws.conversations ?? []).filter(c => c.tool === 'codex' &&
    c.threadId !== process.env.CODEX_THREAD_ID && ws.recallFolders?.includes(c.folder)).length;
  if (represented > 0 && represented < connected)
    warnings.push('Excerpts represent ' + represented + ' of ' + connected + ' connected Codex threads. Use focused recall to check gaps.');
  return {
    ...(briefOnly || process.env.RWS_CATCH_UP_MODE === 'brief' ? { mode: 'brief' } :
      { mode: 'review', revision: version, save }),
    workspace: ws.name, focus: focus || undefined, note: ws.note, tasks: ws.tasks,
    decisions: currentDecisions(ws), candidates: decisionSuggestions(ws, documents(ws)),
    history: { connected: linked, connectedThreads: connected, representedThreads: represented,
      coverage: 'Up to eight excerpts from recent messages in connected Codex folders.', excerpts },
    warnings,
    sources: sources.map(s => ({
      id: s.id, title: s.title, kind: s.kind, scope: s.scope, category: s.category,
      freshness: s.freshness, checkInputs: s.affected ? s.changedInputs : undefined,
      // Signed URLs and query strings do not belong in routine reviews.
      ...(/^https?:/i.test(s.path) ? { unverifiedHost: new URL(s.path).hostname } : { path: s.path }),
    })),
  };
}

const key = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !allowed.includes(k))) throw Error('Unexpected catch-up fields');
}

export function applyCatchUp(id, changes) {
  if (process.env.RWS_CATCH_UP_MODE === 'brief') throw Error('Brief-only sessions cannot apply catch-up changes.');
  fields(changes, ['revision','note','tasks','decisions']);
  const { tasks = [], decisions = [], note } = changes;
  if (!Array.isArray(tasks) || !Array.isArray(decisions) ||
      (!tasks.length && !decisions.length && note === undefined)) throw Error('Provide proposed changes');
  const result = update(id, ws => {
    if (ws.archived) throw Error('Restore this workspace first');
    if (changes.revision !== revision(ws)) throw Error('Workspace changed. Review the current note, tasks and decisions again.');
    const edited = new Set();
    for (const task of tasks) {
      fields(task, ['id','title','detail','status']);
      if (task.id !== undefined) {
        if (!task.id || edited.has(task.id)) throw Error('Choose each existing task once');
        edited.add(task.id);
      }
      if (task.title && ws.tasks.some(t => t.id !== task.id && key(t.title) === key(task.title)))
        throw Error('A task with that title already exists. Reuse its ID.');
      editRecord(ws, task.id === undefined ? 'task.add' : 'task.edit', task);
    }
    for (const d of decisions) {
      fields(d, ['text','candidate','scope','replaces']);
      if (d.candidate !== undefined) {
        if (d.text !== undefined) throw Error('Choose a candidate or a new decision');
        resolveDecision(ws, documents(ws), { ...d, id: d.candidate, choice: 'accept' });
      } else {
        if (currentDecisions(ws).some(old => key(old.scope) === key(d.scope) && key(old.text) === key(d.text)))
          throw Error('That decision already exists');
        editRecord(ws, 'decision.add', d);
      }
    }
    if (note !== undefined) editRecord(ws, 'note.set', { text: note });
  });
  return { revision: revision(result), noteUpdated: note !== undefined, tasks: tasks.length, decisions: decisions.length };
}
