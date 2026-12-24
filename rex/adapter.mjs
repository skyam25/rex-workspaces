// Local Rex 1.0.1. All commands use the documented CLI, never the user's focus.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const macRex = '/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex';
const tools = new Set(['claude', 'codex']);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
function fullId(id, type) {
  if (
    typeof id !== 'string' ||
    !id.startsWith(type + ':') ||
    !uuid.test(id.slice(type.length + 1))
  ) {
    throw new Error('Expected a full Rex ' + type + ' ID');
  }
  return id;
}

export function rexBin() {
  return process.env.RWS_REX || (existsSync(macRex) ? macRex : 'rex');
}

function call(args, stdin) {
  const reply = spawnSync(rexBin(), ['--autostart=false', ...args], {
    encoding: 'utf8',
    timeout: 12000,
    maxBuffer: 8 * 1024 * 1024,
    input: stdin == null ? undefined : JSON.stringify(stdin),
    stdio: [stdin == null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  if (reply.error || reply.status !== 0) {
    if (reply.error?.code === 'ENOENT')
      throw new Error('Rex CLI missing. Install Rex or set RWS_REX.');
    const message = reply.error?.message || reply.stderr.trim().slice(0, 500) || 'command failed';
    throw new Error('Rex ' + args[0] + ' failed. ' + message);
  }
  if (args[0] === 'focus') return;
  try {
    return JSON.parse(reply.stdout);
  } catch {
    throw new Error('Rex returned an unreadable response. Check the session before retrying.');
  }
}

function server() {
  const s = call(['server', 'status', '--json']);
  if (!s.instance_id || !s.host_id || s.you?.transport !== 'unix') {
    throw new Error('Use a local Rex server with a Unix socket on the workspace host.');
  }
  return {
    ok: true,
    version: s.rex_version,
    hostId: s.host_id,
    instanceId: s.instance_id,
    sessionCount: s.session_count,
    apiRevision: s.api_revision,
  };
}

export function status() {
  try {
    return server();
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function assertHost(ws, live) {
  if (ws.hostId && ws.hostId !== live.hostId)
    throw new Error('Workspace belongs to a different Rex host.');
}

function workspaceArgs(ws) {
  if (ws.archived) throw new Error('Restore this workspace first.');
  if (!ws.id || !isAbsolute(ws.folder) || !statSync(ws.folder).isDirectory()) {
    throw new Error('Expected a local project folder and workspace ID.');
  }
  const args = ['--cwd', ws.folder, '--env', 'RWS_WORKSPACE=' + ws.id];
  if (process.env.RWS_HOME) args.push('--env', 'RWS_HOME=' + process.env.RWS_HOME);
  return args;
}

export function open(ws, { existingOnly = false } = {}) {
  const args = workspaceArgs(ws);
  const live = server();
  assertHost(ws, live);
  // Labels and ID suffixes can also name sessions. Only reuse an exact full ID.
  if (ws.sessionId) {
    fullId(ws.sessionId, 'session');
    const listing = call(['ls', '--json']);
    if (!Array.isArray(listing.sessions)) throw new Error('Cannot verify existing Rex sessions.');
    if (listing.sessions.some((s) => s.session_id === ws.sessionId)) {
      return { sessionId: ws.sessionId, hostId: live.hostId, created: false };
    }
  }
  if (existingOnly)
    throw new Error('Workspace session disappeared. Open the workspace again before launching.');
  const name = ws.name.startsWith('-') ? 'RWS ' + ws.name : ws.name;
  const made = call(['new', name, ...args, '--window', 'Terminal', '--json']);
  return { sessionId: fullId(made.session_id, 'session'), hostId: live.hostId, created: true };
}

// A palette helper inherits the GUI server's PATH, which can omit Homebrew.
// Use the same absolute executable for the preflight and the terminal launch.
export function agentExecutable(tool) {
  if (!tools.has(tool)) throw new Error('Choose claude or codex.');
  const dirs = [
    ...(process.env.PATH || '').split(delimiter),
    join(homedir(), '.local/bin'),
    ...(process.platform === 'darwin' ? ['/opt/homebrew/bin'] : []),
    '/usr/local/bin',
  ];
  for (const dir of new Set(dirs)) {
    if (!isAbsolute(dir)) continue;
    const path = join(dir, tool);
    try {
      if (!statSync(path).isFile()) continue;
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // Missing, inaccessible or broken symlink. Continue searching.
    }
  }
  return null;
}

export function launch(ws, tool) {
  if (!tools.has(tool)) throw new Error('Choose claude or codex.');
  const args = workspaceArgs(ws);
  const { sessionId, hostId } = open(ws, { existingOnly: Boolean(ws.sessionId) });
  // Codex's shared daemon can inherit a different terminal's environment.
  // Direct CLI users may also have tools available only in their login shell.
  const cmd = [agentExecutable(tool) ?? tool];
  if (tool === 'codex') cmd.push('--no-daemon');
  const made = call(['run', '-s', sessionId, ...args, '--label', tool, '--json', '--', ...cmd]);
  const result = { sessionId, hostId, blockId: fullId(made.block_ids?.[0], 'block'), tool };
  const info = terminal(result, 'process');
  if (info.last_exit != null)
    throw new Error('Agent exited during launch. Check the new Rex tab and login PATH.');
  return result;
}

function inspect(blockId) {
  fullId(blockId, 'block');
  const { block, session_id } = call(['block', 'inspect', blockId, '-s', blockId, '--json']);
  if (block?.block_id !== blockId || block.creator_name !== 'com.superlogical.terminal') {
    throw new Error('Rex block is missing or is not a terminal.');
  }
  return { sessionId: fullId(session_id, 'session'), hostId: block.host_id };
}

export function sessionForBlock(blockId) {
  return inspect(blockId).sessionId;
}

function terminal({ blockId, sessionId }, method, args) {
  return call(
    ['block', 'call', '-s', sessionId, '-b', blockId, method, ...(args ? ['-'] : [])],
    args,
  );
}

function foreground(target) {
  const { foreground: p, last_exit } = terminal(target, 'process');
  if (last_exit != null || !Number.isSafeInteger(p?.pid) || p.pid < 1 || !p.name) {
    throw new Error('No live foreground process.');
  }
  const names = [p.name, p.path, p.invoked_path].filter(Boolean).map((x) => basename(x));
  if (
    !tools.has(target.tool) ||
    !names.some(
      (name) => name === target.tool || (target.tool === 'claude' && name === 'claude-code'),
    )
  ) {
    throw new Error('The foreground program is not the expected agent.');
  }
  return p;
}

// A new SessionStart supersedes previous reviews even when /clear or /resume
// kept the same process. This small marker also invalidates stale caller snapshots.
function marker(blockId) {
  fullId(blockId, 'block');
  const base = process.env.RWS_HOME || join(homedir(), '.local/state/rex-workspaces');
  return join(base, 'registrations', blockId.slice(6) + '.json');
}
function registrationKey(a) {
  return JSON.stringify([
    a.id,
    a.threadId,
    a.tool,
    a.pid,
    a.name,
    a.blockId,
    a.sessionId,
    a.hostId,
    a.instanceId,
  ]);
}

export function register(ws, { tool, threadId, blockId }) {
  if (
    ws.archived ||
    !tools.has(tool) ||
    typeof threadId !== 'string' ||
    !/^[A-Za-z0-9_.-]{1,200}$/.test(threadId)
  ) {
    throw new Error('Invalid agent registration.');
  }
  const live = server();
  assertHost(ws, live);
  const { sessionId, hostId } = inspect(blockId);
  if (ws.sessionId !== sessionId || hostId !== live.hostId)
    throw new Error('Agent is outside this workspace session.');
  const agent = {
    id: randomUUID(),
    tool,
    threadId,
    sessionId,
    hostId,
    instanceId: live.instanceId,
    blockId,
    registeredAt: Date.now(),
  };
  const p = foreground(agent);
  agent.pid = p.pid;
  agent.name = p.name;
  const path = marker(blockId);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + '.' + agent.id;
  writeFileSync(temp, registrationKey(agent), { flag: 'wx', mode: 0o600 });
  renameSync(temp, path);
  return agent;
}

function verifyMarker(agent) {
  let current;
  try {
    current = readFileSync(marker(agent.blockId), 'utf8');
  } catch {}
  if (current !== registrationKey(agent))
    throw new Error('Agent registration changed. Reopen from the current conversation.');
}

function checkProcess(agent) {
  const p = foreground(agent);
  if (p.pid !== agent.pid || p.name !== agent.name) throw new Error('The agent process changed.');
  verifyMarker(agent);
}

function verify(agent) {
  verifyMarker(agent);
  const live = server();
  assertHost(agent, live);
  if (agent.instanceId !== live.instanceId)
    throw new Error('Rex restarted. Register this conversation again.');
  const block = inspect(agent.blockId);
  if (block.sessionId !== agent.sessionId || block.hostId !== agent.hostId)
    throw new Error('The agent moved to another session.');
  checkProcess(agent);
}

export function capture(agent) {
  verify(agent);
  const view = terminal(agent, 'format', { format: 'text', trim: true, max_bytes: 32768 });
  checkProcess(agent);
  if (typeof view.content !== 'string') throw new Error('No screen text available.');
  return view.content.trimEnd() + (view.eof === false && view.id ? '\n…' : '');
}

export function deliver(agent, text) {
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    Buffer.byteLength(text) > 64000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text)
  )
    throw new Error('Invalid draft text or size.');
  verify(agent);
  const modes = terminal(agent, 'modes').modes;
  if (!modes?.some((m) => m.name === 'bracketed_paste' && m.set === true)) {
    throw new Error('Agent does not support bracketed paste. Copy the draft manually.');
  }
  const { records } = terminal(agent, 'program_status');
  if (
    !Array.isArray(records) ||
    records.length !== 1 ||
    records[0].state !== 'idle' ||
    records[0].owner?.pid !== agent.pid ||
    records[0].owner?.name !== agent.name
  ) {
    throw new Error(
      'Agent is busy, blocked, or has no verified idle status. Copy the draft manually.',
    );
  }
  checkProcess(agent);
  // Rex 1.0.1 exposes write without a conditional PID check. Keep data free
  // of Return, Tab and control characters even if the process exits mid-write.
  const safe = text.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ↵ ').replaceAll('\t', '    ');
  const data = '\x1b[200~' + safe + '\x1b[201~';
  const receipt = terminal(agent, 'write', { data });
  if (receipt.bytes_written !== Buffer.byteLength(data))
    throw new Error('Draft write uncertain. Check the agent before retrying.');
  return { drafted: true, submitted: false, bytesWritten: receipt.bytes_written };
}

// A real terminal window runs the long-lived view. rex.exec jobs would end
// when the palette action returns.
export function selectBlock(ws, blockId) {
  const sessionId = fullId(ws.sessionId, 'session');
  const blocks = call(['block', 'ls', '-s', sessionId, '--json']).blocks;
  const block = blocks.find((b) => b.block_id === blockId && b.window_id);
  if (!block) throw Error('The Rex tab closed during startup. Check the command and login PATH.');
  return { sessionId, windowId: fullId(block.window_id, 'window'), blockId };
}

export function showPanel(ws, split = false) {
  assertHost(ws, server());
  if (ws.panelBlockId) {
    const blocks = call(['block', 'ls', '-s', fullId(ws.sessionId, 'session'), '--json']).blocks;
    const panel = blocks.find(
      (b) =>
        b.block_id === ws.panelBlockId &&
        b.window_id &&
        b.creator_name === 'com.superlogical.terminal',
    );
    if (panel) {
      call(['focus', '-s', ws.sessionId, fullId(panel.block_id, 'block')]);
      return selectBlock(ws, panel.block_id);
    }
  }
  const result = launchView(ws, 'panel', split);
  return selectBlock(ws, result.blockId);
}

export function launchView(ws, view, split = false) {
  if (!['panel', 'dashboard'].includes(view)) throw new Error('Unknown view.');
  const args = workspaceArgs(ws);
  const sessionId = fullId(ws.sessionId, 'session');
  assertHost(ws, server());
  const entry = new URL('../bin/rws', import.meta.url);
  const made = call([
    'run',
    '-s',
    sessionId,
    ...args,
    ...(split ? ['--split=right', '--ratio', '36', '--focus=false'] : []),
    '--label',
    'RWS ' + view,
    '--json',
    '--shell=none',
    '--',
    process.execPath,
    fileURLToPath(entry),
    view,
    ws.id,
    ...(view === 'dashboard' ? ['--open'] : []),
  ]);
  return { sessionId, blockId: fullId(made.block_ids?.[0], 'block') };
}

// The filesystem transfer provider in 1.0.1 cannot display a directory.
// Probe the exact flavor, since client and server versions can differ.
export function supportsFileBlock(flavor) {
  const types = call(['block', 'types', '--json']);
  return types.creators?.some((c) => c.flavors?.some((f) => f.flavor === flavor)) ?? false;
}

export function openFileBlock(ws, relativePath = null) {
  if (ws.archived) throw new Error('Restore this workspace first.');
  const sessionId = fullId(ws.sessionId, 'session');
  const folder = realpathSync(ws.folder);
  const browse = relativePath === null;
  const flavor = browse ? 'com.superlogical.fs.browser' : 'com.superlogical.viewer.file';
  const options = { working_dir: folder };
  if (!browse) {
    const path = realpathSync(resolve(folder, relativePath));
    const rel = relative(folder, path);
    if (
      !rel ||
      rel === '..' ||
      rel.startsWith('..' + sep) ||
      isAbsolute(rel) ||
      !statSync(path).isFile()
    ) {
      throw new Error('Choose a regular file within the project.');
    }
    delete options.working_dir;
    options.path = path;
  }
  assertHost(ws, server());
  if (!supportsFileBlock(flavor)) {
    if (!browse && existsSync('/usr/bin/less')) {
      const made = call([
        'run',
        '-s',
        sessionId,
        ...workspaceArgs(ws),
        '--env',
        'LESSSECURE=1',
        '--env',
        'LESS=',
        '--env',
        'LESSOPEN=',
        '--env',
        'LESSHISTFILE=-',
        '--label',
        'RWS file',
        '--json',
        '--shell=none',
        '--',
        '/usr/bin/less',
        '--',
        options.path,
      ]);
      return { sessionId, blockId: fullId(made.block_ids?.[0], 'block'), flavor: 'less' };
    }
    throw new Error('These file blocks need a compatible preview of Rex Server and the Mac app.');
  }
  const created = call(['block', 'new', '-s', sessionId, '--json', flavor, '-'], options);
  return { sessionId, blockId: fullId(created.block_ids?.[0], 'block'), flavor };
}

// A global pane list needs no saved workspace. Only split the invoking local tab.
export function showFolders(blockId) {
  const { sessionId, hostId } = inspect(blockId);
  if (hostId !== server().hostId) throw Error('Open a local terminal first.');
  const { blocks } = call(['block', 'ls', '-s', sessionId, '--json']);
  const windowId = fullId(blocks.find((b) => b.block_id === blockId)?.window_id, 'window');
  const existing = blocks.find((b) => b.window_id === windowId && b.label === 'RWS folders');
  if (existing) {
    call(['focus', '-s', sessionId, fullId(existing.block_id, 'block')]);
    return { sessionId, windowId, blockId: existing.block_id };
  }
  const made = call([
    'split',
    '-s',
    sessionId,
    '-w',
    windowId,
    '-b',
    blockId,
    '--split=left',
    '--ratio',
    '32',
    '--focus=false',
    '--label',
    'RWS folders',
    '--json',
    '--shell=none',
    '--',
    process.execPath,
    fileURLToPath(new URL('../bin/rws', import.meta.url)),
    'tabs',
  ]);
  return selectBlock({ sessionId }, made.block_ids[0]);
}
