// Print instructions. This doesn't write files or touch the running Rex server.
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { homedir } from 'node:os';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'rex');
const quote = (part) => "'" + part.replaceAll("'", "'\\''") + "'";
const lua = (text) => JSON.stringify(text);
console.log('Optional Rex palette integration');
console.log('Run in a shell. Keep an existing rws.lua if the link name is taken.');
console.log('mkdir -p ' + quote(dir));
console.log('ln -s ' + quote(join(root, 'rex/rws.lua')) + ' ' + quote(join(dir, 'rws.lua')));
console.log('\nAppend this one line to ' + join(dir, 'init.lua'));
console.log(
  'require("rws")(' +
    lua(process.execPath) +
    ', ' +
    lua(root) +
    (process.argv.includes('--preview') ? ', true)' : ')'),
);
console.log('\nReview rex config check before running rex config reload.');
for (const [tool, file] of [
  ['claude', '~/.claude/settings.json'],
  ['codex', join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'hooks.json')],
]) {
  const command = [process.execPath, join(root, 'integrations/session-start.mjs'), tool]
    .map(quote)
    .join(' ');
  console.log('\nOptional ' + tool + ' hook. Append this object to hooks.SessionStart in ' + file);
  console.log(JSON.stringify({ hooks: [{ type: 'command', command, timeout: 15 }] }, null, 2));
}
console.log('\nKeep all existing entries. Review the new Codex hook with /hooks.');
