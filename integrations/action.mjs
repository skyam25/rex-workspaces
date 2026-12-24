// Only send picker metadata and precise Rex targets back to Lua.
import { dispatch } from '../core/actions.mjs';
import { picker } from '../core/folders.mjs';
import { get, update } from '../core/store.mjs';
import {
  agentExecutable,
  launchView,
  openFileBlock,
  selectBlock,
  showPanel,
  showFolders,
  supportsFileBlock,
} from '../rex/adapter.mjs';

function run(action, id, arg) {
  if (action === 'sidebar') return showFolders(id);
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
    !['new', 'open', 'panel', 'dashboard', 'claude', 'codex', 'browser', 'viewer'].includes(action)
  )
    throw Error('Unknown action.');
  if (action === 'claude' || action === 'codex') {
    const ws = dispatch({ action: 'rex.launch', id, data: { tool: action } });
    return selectBlock(ws, ws.lastLaunch.blockId);
  }
  const prior = get(id);
  const ws = dispatch({ action: 'rex.open', id });
  if (action === 'browser' || action === 'viewer') {
    if (action === 'viewer' && !arg) throw Error('A file path is required.');
    return selectBlock(ws, openFileBlock(ws, action === 'viewer' ? arg : null).blockId);
  }
  if (action === 'dashboard') return selectBlock(ws, launchView(ws, action).blockId);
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
