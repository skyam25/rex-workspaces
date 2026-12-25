// Launch support is independent from transcript readers and verified Rex registration.
export const engines = Object.freeze({
  codex: { label: 'Codex', modelFlag: true },
  claude: { label: 'Claude Code', modelFlag: true },
  pi: { label: 'Pi', modelFlag: true },
  opencode: { label: 'OpenCode', modelFlag: false },
});

export function checkEngine(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(engines,tool))
    throw Error('Choose codex, claude, pi or opencode.');
  return tool;
}

function checkRole(role) {
  if (typeof role !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(role) ||
      Object.hasOwn(Object.prototype, role))
    throw Error('Choose a role starting with a lowercase letter, using up to 40 letters, digits, _ or -.');
  return role;
}

// Account availability changes independently of RWS. Validate one identifier
// here and let the engine decide whether that model is available.
function checkModel(model) {
  if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(model))
    throw Error('Choose a model ID without spaces or command flags.');
  return model;
}

export function setRoleModel(ws, role, model) {
  if (ws.archived) throw Error('Restore this workspace first');
  checkRole(role);
  const models = { ...ws.agentModels };
  if (model === null || model === '') delete models[role];
  else models[role] = checkModel(model);
  ws.agentModels = models;
  return models;
}

export function resolveModel(ws, { role, model } = {}) {
  if (role != null && role !== '') checkRole(role);
  if (model != null && model !== '') return checkModel(model);
  if (role && Object.hasOwn(ws.agentModels ?? {}, role)) return checkModel(ws.agentModels[role]);
  // Omit --model so the existing Codex configuration stays in effect.
  return undefined;
}

export function launchSelection(ws, tool, options = {}) {
  checkEngine(tool);
  const { role, model } = options;
  if (role != null && role !== '') checkRole(role);
  if (!engines[tool].modelFlag && model != null && model !== '')
    throw Error('Choose the interactive model in OpenCode settings.');
  // Never pass a saved Codex role preference to another provider.
  const resolved = resolveModel(tool === 'codex' ? ws : {}, {role,model});
  return { ...(role && { role }), ...(resolved && { model: resolved }) };
}

export function catchUpSelection(ws, overrides = {}) {
  const saved = ws.catchUp ?? {};
  const tool = checkEngine(overrides.tool ?? saved.tool ?? 'codex');
  const mode = overrides.mode ?? saved.mode ?? 'review';
  if (!['review','brief'].includes(mode)) throw Error('Choose review or brief mode.');
  const model = overrides.model === undefined ? saved.models?.[tool] : overrides.model;
  return { tool, mode, ...launchSelection(ws, tool, { role:'review', model }) };
}

export function setCatchUp(ws, data) {
  if (ws.archived) throw Error('Restore this workspace first');
  const {tool,mode} = catchUpSelection(ws, data);
  const models = { ...ws.catchUp?.models };
  if (data.model === '' || data.model === null) delete models[tool];
  else if (data.model !== undefined) models[tool] = checkModel(data.model);
  ws.catchUp = { tool, mode, models };
}
