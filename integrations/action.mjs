// Only send picker metadata and precise Rex targets back to Lua.
import { dispatch } from '../core/actions.mjs';
import { webAddress } from './web.mjs';
import { picker } from '../core/folders.mjs';
import { get, update } from '../core/store.mjs';
import { menu } from '../rex/sessions.mjs';
import {
  agentExecutable,
  launchView,
  openFileBlock,
  selectBlock,
  showPanel,
  supportsFileBlock,
} from '../rex/adapter.mjs';

function run(action, id, arg) {
  if (action === 'session-menu') {
    const target = JSON.parse(arg);
    const context = menu(id,target.windowId,target.blockId);
    if (context.owner && !context.owner.archived)
      context.engines = dispatch({action:'catch-up.config',id:context.owner.id}).engines;
    return context;
  }
  if (['link','unlink','create-linked','move-tab'].includes(action)) {
    const data = JSON.parse(arg);
    if (data.previous === '') data.previous = null;
    const result = dispatch({action:'rex.'+action,id,data});
    return action === 'move-tab' ? result : {sessionId:data.sessionId, workspace:result.name};
  }
  if (action === 'agent' || action === 'catch-up') {
    const ws = dispatch({action:action === 'agent' ? 'rex.launch' : 'rex.catch-up',id,data:JSON.parse(arg)});
    return selectBlock(ws, ws.lastLaunch.blockId);
  }
  if (action === 'dashboard_rex' || action === 'project-panel')
    return dispatch({action:action === 'project-panel' ? 'rex.project-panel' : 'rex.dashboard',id});
  if (action === 'tabs' || action === 'jump') {
    return import('../rex/tabs.mjs').then(async ({ snapshot, pickerRows, focus }) =>
      action === 'tabs' ? pickerRows(await snapshot()) : focus(JSON.parse(id)),
    );
  }
  if (action === 'list') return dispatch({ action }).filter((w) => !w.archived);
  if (action === 'folders') return picker(id);
  if (action === 'files') return picker(arg, get(id).folder);
  if (action === 'nativeBrowser') return supportsFileBlock('com.superlogical.fs.browser');
  if (action === 'installed') return Boolean(agentExecutable(id));
  if (action === 'create') return dispatch({ action, data: { name: id, folder: arg } }).id;
  if (action === 'new') id = run('create', id, arg);
  if (
    !['new', 'open', 'panel', 'dashboard', 'chrome', 'claude', 'codex', 'browser', 'viewer'].includes(action)
  )
    throw Error('Unknown action.');
  if (action === 'claude' || action === 'codex') {
    const ws = dispatch({ action: 'rex.launch', id, data: { tool: action } });
    return selectBlock(ws, ws.lastLaunch.blockId);
  }
  if (action === 'chrome') arg = webAddress(arg);
  const prior = get(id);
  const ws = dispatch({ action: 'rex.open', id });
  if (action === 'browser' || action === 'viewer') {
    if (action === 'viewer' && !arg) throw Error('A file path is required.');
    return selectBlock(ws, openFileBlock(ws, action === 'viewer' ? arg : null).blockId);
  }
  if (['dashboard', 'chrome'].includes(action))
    return selectBlock(ws, launchView(ws, action, false, arg).blockId);
  const fresh = prior.sessionId !== ws.sessionId;
  if (fresh || action === 'panel') {
    let result;
    update(id, (current) => {
      if (current.sessionId !== ws.sessionId || current.archived)
        throw Error('Workspace changed. Reopen it.');
      result = showPanel(current, fresh);
      current.panelBlockId = result.blockId;
    });
    return result;
  }
  return { sessionId: ws.sessionId };
}
try {
  console.log(JSON.stringify(await run(...process.argv.slice(2))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
