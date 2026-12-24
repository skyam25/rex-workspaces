// Shared command hook. No prompts, no stdout, no account edits.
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
  register({ workspace: env.RWS_WORKSPACE, tool, threadId: event.session_id, blockId: env.REX_BLOCK });
}
if (import.meta.main && process.env.REX_BLOCK && process.env.RWS_WORKSPACE) {
  try {
    const { register } = await import('../core/actions.mjs');
    await onStart(process.argv[2], process.env, process.stdin, register);
  } catch (error) {
    // A registration failure must not break the user's agent startup.
    if (process.env.RWS_DEBUG) console.error('RWS registration failed.', error.message);
  }
}
