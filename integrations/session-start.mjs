// Registration is silent unless this workspace opted in to a startup brief.
// Providers consume hookSpecificOutput directly. Never type into a terminal.
export async function onStart(tool, env, stream, register) {
  if (!['claude', 'codex'].includes(tool) || !env.REX_BLOCK || !env.RWS_WORKSPACE) return;
  let payload = '';
  for await (const chunk of stream.setEncoding('utf8')) {
    payload += chunk;
    if (payload.length > 256 * 1024) return;
  }
  const event = JSON.parse(payload);
  if (
    event?.hook_event_name !== 'SessionStart' ||
    event.agent_id ||
    event.agent_type ||
    typeof event.session_id !== 'string' ||
    !event.session_id
  )
    return;
  const ws = await register({
    workspace: env.RWS_WORKSPACE, tool, threadId: event.session_id, blockId: env.REX_BLOCK,
  });
  if (ws?.autoContext !== true || !ws.sessionId || ws.archived || ws.id !== env.RWS_WORKSPACE) return;
  const active = ws.agents.find((a) => a.blockId === env.REX_BLOCK);
  if (!active || active.sessionId !== ws.sessionId || active.tool !== tool ||
      active.threadId !== event.session_id) return;
  const { brief } = await import('../core/brief.mjs');
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: brief(ws, '', env.RWS_ROLE).text } };
}
if (import.meta.main && process.env.REX_BLOCK && process.env.RWS_WORKSPACE) {
  try {
    const { register } = await import('../core/actions.mjs');
    const response = await onStart(process.argv[2], process.env, process.stdin, register);
    if (response) console.log(JSON.stringify(response));
  } catch (error) {
    // A registration failure must not break the user's agent startup.
    if (process.env.RWS_DEBUG) console.error('RWS registration failed.', error.message);
  }
}
