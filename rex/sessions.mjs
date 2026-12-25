// Explicit session association. Foreground paths are hints only. Never read terminal text.
import { isAbsolute, relative, sep } from 'node:path';
import { assertHost, call, fullId, server } from './adapter.mjs';
import { digest } from '../core/reading.mjs';
import { conversations } from '../core/conversations.mjs';
import { create, get, list, update } from '../core/store.mjs';

function inspect(sessionId) {
  fullId(sessionId,'session');
  const view = call(['session','inspect',sessionId,'--json']);
  if (view.session_id !== sessionId) throw Error('Session changed. Open the menu again.');
  const tabs = (view.windows ?? []).map(tab => {
    const panes = tab.layers.flatMap(layer => layer.blocks).map(block => {
      const blockId = fullId(block.block_id,'block');
      let folder;
      if (block.creator_name === 'com.superlogical.terminal') {
        try {
          const process = call(['block','call','-s',sessionId,'-b',blockId,'process']);
          const cwd = process.foreground?.cwd;
          if (process.last_exit == null && typeof cwd === 'string' && isAbsolute(cwd) &&
              !/[\x00-\x1f\x7f]/.test(cwd)) folder = cwd;
        } catch { /* The pane may have exited. Keep the pane count visible. */ }
      }
      return { blockId, folder };
    });
    return { windowId:fullId(tab.window_id,'window'), label:tab.label, focused:tab.focused_block_id, panes };
  });
  const panes = tabs.flatMap(t => t.panes);
  return {
    sessionId, label:view.label, tabs:tabs.length, panes:panes.length,
    folders:[...new Set(panes.map(p => p.folder).filter(Boolean))],
    version:digest(JSON.stringify([sessionId, view.label, tabs])), windows:tabs,
  };
}

export function sessionList(ws) {
  const {hostId,instanceId} = server();
  const workspaces = list();
  const sessions = call(['ls','--json']).sessions.map(({session_id}) => {
    const {windows, ...details} = inspect(session_id);
    const owner = workspaces.find(w => w.sessionId === session_id);
    return { ...details, linkedName:owner?.name ?? null };
  });
  return {hostId,instanceId,linkedId:ws.sessionId ?? null,sessions};
}

export function checkSession(data, live = server()) {
  if (live.hostId !== data.hostId || live.instanceId !== data.instanceId)
    throw Error('Rex server changed. Refresh before continuing.');
  const session = inspect(data.sessionId);
  if (session.version !== data.version) throw Error('Session layout or folders changed. Review again.');
  return session;
}

export function setSession(ws, sessionId, hostId) {
  if (ws.sessionId !== sessionId) {
    ws.conversations = conversations(ws).filter(c => c.source !== 'herdr');
    ws.agents = [];
    for (const field of ['dashboardBlockId','dashboardProcess','panelBlockId','panelProcess','lastLaunch'])
      delete ws[field];
  }
  ws.sessionId = sessionId;
  if (hostId) ws.hostId = hostId;
}

function bind(ws, data) {
  if (ws.archived) throw Error('Restore this workspace first.');
  if ((ws.sessionId ?? null) !== data.previous) throw Error('Workspace link changed. Review again.');
  const live = server();
  assertHost(ws,live);
  checkSession(data,live);
  setSession(ws,data.sessionId,live.hostId);
}

export const link = (id,data) => update(id,ws => bind(ws,data));
export const createLinked = data => create({name:data.name, folder:data.folder},ws => bind(ws,data));
export const unlink = (id,{previous}) => update(id,ws => {
  if (!previous || ws.sessionId !== previous) throw Error('Workspace link changed. Review again.');
  setSession(ws,null);
});

function match(w, folder) {
  return folder && [w.folder,...(w.folders ?? [])].some(root => {
    const path = relative(root,folder);
    return path !== '..' && !path.startsWith('..'+sep) && !isAbsolute(path);
  });
}

// Return only metadata used by the native command picker.
export function menu(sessionId, windowId, blockId) {
  const {hostId,instanceId} = server();
  const {windows,...session} = inspect(sessionId);
  const window = windows.find(t => t.windowId === windowId);
  if (!window) throw Error('No current Rex tab. Reopen the menu in a tab.');
  const focus = window.panes.find(p => p.blockId === (blockId || window.focused));
  const workspaces = list();
  const owner = workspaces.find(w => w.sessionId === sessionId);
  const choices = workspaces.filter(w => !w.archived && w.id !== owner?.id &&
    (!w.hostId || w.hostId === hostId)).map(w => ({
      id:w.id, name:w.name, folder:w.folder, previous:w.sessionId || '',
      suggested:!!match(w,focus?.folder), waiting:w.tasks.filter(t => t.status === 'waiting').length,
    })).sort((a,b) => Number(b.suggested)-Number(a.suggested));
  return {
    ...session, hostId, instanceId, windowId, folder:focus?.folder,
    tabFolders:[...new Set(window.panes.map(p => p.folder).filter(Boolean))],
    tabPanes:window.panes.length, choices,
    owner: owner && {id:owner.id,name:owner.name,archived:owner.archived,
      folders:[owner.folder,...(owner.folders ?? [])], review:owner.catchUp?.tool || 'codex',
      mode:owner.catchUp?.mode || 'review',waiting:owner.tasks.filter(t => t.status==='waiting').length},
  };
}

// Transfer only the reviewed window. Its running agents keep their original process
// environments. The move grants no history, registration or draft delivery rights.
export function moveTab(id,data,open) {
  const ws = get(id);
  if (ws.archived || (ws.sessionId ?? null) !== data.previous || ws.sessionId === data.sessionId)
    throw Error('Destination changed. Choose a different workspace.');
  const live = server();
  assertHost(ws,live);
  const check = () => {
    const view = checkSession(data);
    const tab = view.windows.find(t => t.windowId === data.windowId);
    if (!tab) throw Error('Tab moved or closed. Refresh the menu.');
    return tab;
  };
  check();
  const target = open(id);
  const {sessionId} = target;
  const tab = check();
  if (get(id).sessionId !== sessionId) throw Error('Destination changed. Reopen the menu.');
  const source = list().find(w => w.sessionId === data.sessionId);
  call(['api','call','-s',data.sessionId,'session.transfer_window','-'],{
    window_id:data.windowId,to_session_id:sessionId,focus:true,
  });
  if (source) update(source.id,w => {
    if (w.sessionId !== data.sessionId) return;
    const moved = new Set(tab.panes.map(p => p.blockId));
    w.conversations = conversations(w).filter(c=>c.source!=='herdr');
    w.agents = w.agents.filter(a => !moved.has(a.blockId));
    for (const kind of ['panel','dashboard']) {
      if (moved.has(w[kind+'BlockId'])) {
        delete w[kind+'BlockId'];
        delete w[kind+'Process'];
      }
    }
    if (moved.has(w.lastLaunch?.blockId)) delete w.lastLaunch;
  });
  return { sessionId,windowId:data.windowId };
}
