import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import * as store from './store.mjs';
import * as rex from '../rex/adapter.mjs';
import * as sessions from '../rex/sessions.mjs';
import * as reviews from './reviews.mjs';
import { preview, migrate } from './import.mjs';
import { browse, directory } from './folders.mjs';
import { transcript } from './transcript.mjs';
import { conversations, readConversation, recordConversation, linkTurn } from './conversations.mjs';
import { acknowledge, linkInput, local, markDelivered, setParked, sourceList, track } from './sources.mjs';
import { currentDecisions, resolveDecision } from './decisions.mjs';
import { checkCitations, decisionDocs, evidence, insights, resolveDuplicate } from './insights.mjs';
import { brief } from './brief.mjs';
import { digest, readProse } from './reading.mjs';
import { refresh, setOrganization } from './organize.mjs';
import { engines, setRoleModel, launchSelection, catchUpSelection, setCatchUp } from './models.mjs';
import { recall } from './recall.mjs';
import { catchUp, focusText } from './catch-up.mjs';

function organizationStatus(ws) {
  return { folders: ws.organizedFolders ?? [], recallFolders: ws.recallFolders ?? [],
    sources: ws.sources?.length ?? 0, conversations: conversations(ws).length, ...ws.organization };
}

export function summary({ id, name, folder, archived, updatedAt, sessionId, tasks }) {
  return {
    id,
    name,
    folder,
    archived,
    updatedAt,
    sessionId,
    waiting: tasks.filter((t) => t.status === 'waiting').length,
  };
}

export function register(input) {
  const sessionId = rex.sessionForBlock(input.blockId);
  const matches = store
    .list()
    .filter(
      (w) => w.sessionId === sessionId && !w.archived && (!input.workspace || w.id === input.workspace),
    );
  if (!sessionId || matches.length !== 1) throw Error('No unique workspace for this session');
  const registered = store.update(matches[0].id, (w) => {
    if (w.archived || w.sessionId !== sessionId) throw Error('Session changed');
    const agent = rex.register(w, input);
    recordConversation(w, agent);
    w.agents = w.agents.filter((a) => a.blockId !== agent.blockId);
    w.agents.push(agent);
  });
  return registered.autoContext || registered.organizedFolders?.length || registered.recallFolders?.length
    ? refresh(registered.id) : registered;
}

function open(id, launchFolder) {
  return store.update(id, (w) => {
    if (w.archived) throw Error('Restore this workspace first');
    // Refuse an invalid launch before creating any Rex windows.
    if (launchFolder !== undefined) rex.launchFolder(w, launchFolder);
    const { sessionId, hostId } = rex.open(w);
    sessions.setSession(w,sessionId,hostId);
  });
}

export function pasteReview(id, data, deliver = rex.deliver) {
  return store.update(id, (w) => {
    const r = w.reviews.find((x) => x.id === data.id);
    if (!r || r.status !== 'ready' || r.revision !== data.revision || !r.feedback)
      throw Error('Review changed. Refresh before pasting.');
    const a = w.agents.find((x) => x.id === r.agentId);
    if (
      !a ||
      !r.recipient ||
      w.archived ||
      a.sessionId !== w.sessionId ||
      !['id', 'tool', 'threadId', 'pid', 'blockId', 'sessionId'].every(
        (key) => a[key] != null && a[key] === r.recipient[key],
      )
    )
      throw Error('Original agent unavailable. Copy feedback instead.');
    if (!deliver(a, r.feedback)?.drafted) throw Error('Draft not confirmed. Check Rex.');
    r.status = 'pasted';
    r.updatedAt = Date.now();
    r.revision++;
  });
}

export function dispatch({ action, id, data = {} }) {
  switch (action) {
    case 'list':
      return store.list().map(summary);
    case 'create':
      return store.create({ ...data, folder: directory(data.folder) });
    case 'folder.list':
      return browse(data.path);
    case 'status':
      return rex.status();
    case 'import.preview':
      return preview();
    case 'import.copy':
      return migrate(id, undefined, data.folder);
    case 'get': {
      const ws = store.get(id);
      checkCitations(ws);
      return { ...ws, currentDecisions: currentDecisions(ws) };
    }
    case 'brief':
      return brief(refresh(id), data.query);
    case 'catch-up':
      return catchUp(refresh(id), data.briefOnly === true, data.focus);
    case 'catch-up.config':
    case 'catch-up.set': {
      const ws = action === 'catch-up.set'
        ? store.update(id, w => setCatchUp(w, data)) : store.get(id);
      return {
        ...catchUpSelection(ws), models: ws.catchUp?.models ?? {},
        engines: Object.fromEntries(Object.entries(engines).map(([tool, info]) =>
          [tool, { ...info, installed: !!rex.agentExecutable(tool) }])),
      };
    }
    case 'insights':
      return insights(refresh(id));
    case 'organize.set':
      store.update(id, w => setOrganization(w, data));
      return organizationStatus(refresh(id));
    case 'organize.status':
      return organizationStatus(refresh(id));
    case 'recall.set':
      store.update(id, w => {
        const { folder = w.folder, enabled } = data;
        if (w.archived || typeof enabled !== 'boolean' || ![w.folder, ...(w.folders ?? [])].includes(folder))
          throw Error('Choose an attached folder for Codex history.');
        const folders = new Set(w.recallFolders ?? []);
        if (enabled) folders.add(folder);
        else folders.delete(folder);
        w.recallFolders = [...folders];
        w.conversations = (w.conversations ?? []).filter(c => c.source !== 'local' || folders.has(c.folder));
      });
      return organizationStatus(refresh(id));
    case 'recall':
      return recall(refresh(id), data.query);
    case 'model.set':
      return store.update(id, w => setRoleModel(w, data.role, data.model)).agentModels;
    case 'context.set':
      return store.update(id, (ws) => {
        if (ws.archived) throw Error('Restore this workspace first');
        if (typeof data.enabled !== 'boolean') throw Error('Choose whether to share session context');
        ws.autoContext = data.enabled;
      });
    case 'decision.resolve':
    case 'duplicate.resolve': {
      let result;
      store.update(id, (ws) => {
        if (ws.archived) throw Error('Restore this workspace first');
        result = action === 'decision.resolve'
          ? resolveDecision(ws, decisionDocs(ws, evidence(ws).docs), data)
          : resolveDuplicate(ws, data);
      });
      return result;
    }
    case 'index':
    case 'project': {
      const ws = refresh(id);
      checkCitations(ws);
      const sources = sourceList(ws);
      const byId = new Map(sources.map((s) => [s.id, s]));
      for (const pair of ws.relatedPairs ?? []) {
        const [a, b] = pair.split(':').map((key) => byId.get(key));
        if (a && b) {
          (a.related ??= []).push({ id: b.id, title: b.title });
          (b.related ??= []).push({ id: a.id, title: a.title });
        }
      }
      return {
        ...ws,
        folders: ws.folders ?? [],
        conversations: conversations(ws),
        autoContext: ws.autoContext === true,
        currentDecisions: currentDecisions(ws),
        sources,
        insights: action === 'project' ? insights(ws, sources) : undefined,
      };
    }
    case 'folder.attach':
    case 'folder.detach':
      return store.update(id, (w) => {
        if (w.archived) throw Error('Restore this workspace first');
        const folders = (w.folders ??= []);
        if (action === 'folder.attach') {
          const path = directory(data.path);
          if (path !== w.folder && !folders.includes(path)) folders.push(path);
        } else {
          // A disconnected folder can still be detached by its saved path.
          let index = folders.indexOf(data.path);
          if (index < 0) {
            try {
              index = folders.indexOf(directory(data.path));
            } catch {
              // Only an exact saved path can detach a disconnected folder.
            }
          }
          if (index < 0) throw Error('Choose an attached folder');
          const [path] = folders.splice(index, 1);
          w.organizedFolders = w.organizedFolders?.filter(f => f !== path);
          w.recallFolders = w.recallFolders?.filter(f => f !== path);
          w.conversations = w.conversations?.filter(c => c.source !== 'local' || c.folder !== path);
        }
      });
    case 'source.read': {
      const ws = store.get(id);
      const source = ws.sources?.find((s) => s.id === data.id);
      if (!source || /^https?:/i.test(source.path)) throw Error('Choose a local source');
      const file = local(ws, source.path);
      if (file.path !== source.path) throw Error('Source has moved');
      const { text, reason } = readProse(file.path, file.stamp);
      if (text === undefined) throw Error(reason);
      return { text, version: digest(text) };
    }
    case 'source.track':
    case 'source.thread':
    case 'source.input':
    case 'source.delivery':
    case 'source.park':
    case 'source.ack': {
      let item;
      store.update(id, (ws) => {
        if (action === 'source.track') item = track(ws, data);
        if (action === 'source.thread') item = linkTurn(ws, data);
        if (action === 'source.input') item = linkInput(ws, data);
        if (action === 'source.delivery') item = markDelivered(ws, data.id, data.delivered);
        if (action === 'source.ack') item = acknowledge(ws, data.id, data.version);
        if (action === 'source.park') item = setParked(ws, data.id, data.parked);
      });
      return item;
    }
    case 'conversation.list':
      return conversations(refresh(id));
    case 'conversation.read':
      return readConversation(store.get(id), data.tool, data.threadId, true);
    case 'search':
      return store.search(id, data.query);
    case 'rex.sessions':
      return sessions.sessionList(store.get(id));
    case 'rex.link':
      return sessions.link(id,data);
    case 'rex.unlink':
      return sessions.unlink(id,data);
    case 'rex.create-linked':
      return sessions.createLinked({ ...data, folder:directory(data.folder) });
    case 'rex.move-tab':
      return sessions.moveTab(id,data,open);
    case 'rex.dashboard':
    case 'rex.project-panel': {
      const opened = open(id);
      let result;
      store.update(id,w => {
        if (w.sessionId !== opened.sessionId || w.archived) throw Error('Workspace changed. Reopen it.');
        if (action === 'rex.dashboard') {
          result = rex.showDashboard(w);
          w.dashboardBlockId = result.blockId;
        } else {
          result = rex.showPanel(w,true);
          w.panelBlockId = result.blockId;
        }
      });
      return result;
    }
    case 'rex.open':
      return open(id);
    case 'rex.browse':
      return rex.openFileBlock(open(id));
    case 'rex.view': {
      if (!data.path) throw Error('Choose a project file');
      return rex.openFileBlock(open(id), data.path);
    }
    case 'rex.catch-up':
    case 'rex.launch': {
      const prior = store.get(id);
      data = action === 'rex.catch-up'
        ? { ...catchUpSelection(prior, data), catchUp: true, focus: focusText(data.focus) }
        : { ...data, catchUp: false };
      launchSelection(prior, data.tool, data);
      if (!rex.agentExecutable(data.tool))
        throw Error(engines[data.tool].label + ' CLI not found. Check the installation or choose another engine.');
      const ws = open(id, data.folder);
      const launched = rex.launch(ws, data.tool, data.folder, data);
      return store.update(id, (w) => {
        w.lastLaunch = { ...launched, at: Date.now() };
      });
    }
    case 'history.read': {
      const ws = store.get(id);
      const a = ws.source?.sessions?.find((x) => x.session === data.id);
      if (!a) throw Error('No matching imported session');
      return transcript(ws, { tool: a.tool || 'claude', threadId: a.session });
    }
    case 'agent.capture':
    case 'agent.transcript':
    case 'agent.draft': {
      const ws = store.get(id);
      const a = ws.agents.find((a) => a.id === data.id);
      if (!a) throw Error('Unknown agent');
      if (action === 'agent.transcript') return transcript(ws, a);
      if (ws.archived || !ws.sessionId || a.sessionId !== ws.sessionId) throw Error('Inactive agent');
      return action === 'agent.capture' ? rex.capture(a) : rex.deliver(a, data.text);
    }
    case 'artifact.add': {
      const w = store.get(id),
        path = realpathSync(resolve(w.folder, data.path));
      if (!path.startsWith(realpathSync(w.folder) + sep))
        throw Error('Select a file inside this workspace');
      return store.perform(id, action, { path, title: data.title });
    }
    case 'review.start': {
      reviews.start(store.get(id), data);
      return store.get(id);
    }
    case 'review.send':
      return pasteReview(id, data);
    case 'review.finish':
    case 'review.save':
    case 'review.reopen':
      return reviews.change(store.get(id), action, data);
    default:
      return store.perform(id, action, data);
  }
}
