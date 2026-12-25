// Install a self-contained copy so an absent checkout never breaks init.lua loading.
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  lstatSync,
  symlinkSync,
  mkdtempSync,
  rmSync,
  renameSync,
} from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { browsers } from './web.mjs';
import { rexBin } from '../rex/adapter.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const start = '\n-- BEGIN rex-workspaces ',
  end = '\n-- END rex-workspaces\n';
const hash = (text) => createHash('sha256').update(text).digest('hex');

const binding = 'rex.bind("ctrl+cmd+j", "rws_workspace")';

export function build(text, preview, remove, { rexweb = false, chrome = false, inline = false, module = false, shortcut } = {}) {
  const offset = text.indexOf(start);
  if (offset !== -1) {
    const first = text.indexOf('\n', offset + start.length);
    const last = text.indexOf(end, first);
    if (
      first < 0 ||
      last < 0 ||
      text.indexOf(start, first) !== -1 ||
      hash(text.slice(first + 1, last)) !== text.slice(offset + start.length, first)
    )
      throw Error('The managed palette section was edited. Reconcile it manually first.');
    shortcut ??= text.slice(first + 1, last).split("\n").includes(binding);
    text = text.slice(0, offset) + text.slice(last + end.length);
  } else if (text.includes('BEGIN rex-workspaces') || text.includes('END rex-workspaces')) {
    throw Error('Unrecognized palette section. Check init.lua first.');
  }
  if (remove) return text;
  if (/require\s*\(?\s*['"]rws['"]/.test(text)) throw Error('Manual RWS integration already present.');
  const lua = readFileSync(join(root, 'rex/rws.lua'), 'utf8');
  const setup = module && !/require\s*\(?\s*['"]rexweb['"]/.test(text)
    ? 'if pcall(require, "rexweb") then require("rexweb").setup{key=false, rws_node=' +
      JSON.stringify(process.execPath) + ', rws_web=' + JSON.stringify(join(root, 'integrations/web.mjs')) + '} end\n'
    : '';
  const body = setup +
    'do\nlocal install = (function()\n' +
    lua +
    '\nend)()\ninstall(' +
    [process.execPath, root, preview, rexweb || inline, chrome].map((x) => JSON.stringify(x)).join(', ') +
    ')\n' + (shortcut ? binding + '\n' : '') + 'end';
  return text + start + hash(body) + '\n' + body + end;
}

function run() {
  const { values } = parseArgs({
    options: { shortcut: { type: 'boolean' }, 'no-shortcut': { type: 'boolean' }, apply: { type: 'boolean' }, remove: { type: 'boolean' }, preview: { type: 'boolean' } },
  });
  const path = resolve(
    process.env.REX_CONFIG ||
      join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'rex/init.lua'),
  );
  const existed = existsSync(path);
  if (existed && !lstatSync(path).isFile())
    throw Error('Set REX_CONFIG to the regular config file directly.');
  const original = existed ? readFileSync(path, 'utf8') : '';
  const web = browsers();
  if (values.shortcut && values['no-shortcut']) throw Error('Choose one shortcut option.');
  web.shortcut = values['no-shortcut'] ? false : values.shortcut;
  const mod = join(dirname(path), 'rexweb');
  web.module = web.rexweb && existsSync(join(mod, 'init.lua'));
  const candidate = build(original, !!values.preview, !!values.remove, web);
  const temp = mkdtempSync(join(tmpdir(), 'rws-palette-'));
  try {
    const scratch = join(temp, 'init.lua');
    if (existsSync(mod)) symlinkSync(mod, join(temp, 'rexweb'), 'dir');
    writeFileSync(scratch, candidate, { mode: 0o600 });
    const check = spawnSync(rexBin(), ['config', 'check', scratch, '--json'], {
      encoding: 'utf8',
      timeout: 10000,
    });
    if (check.status !== 0)
      throw Error(
        check.error?.message ||
          check.stderr ||
          'Rex refused the combined config. Use the manual setup in docs/REX.md.',
      );
    const info = JSON.parse(check.stdout);
    const count = (info.actions || []).filter((a) => a.name.startsWith('rws_')).length;
    if (count !== (values.remove ? 0 : (values.preview ? 11 : 9) + Number(web.rexweb || web.inline) + Number(web.chrome)))
      throw Error('Unexpected RWS action count. No changes made.');
    console.log(
      'Validated ' + count + ' RWS actions, ' + info.bindings + ' bindings, ' + info.modes + ' modes.',
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  if (original === candidate) return console.log('No changes needed.');
  if (!values.apply) return console.log('Dry run only. Add --apply to update ' + path + '.');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const nonce = randomUUID();
  if (existed) {
    if (!lstatSync(path).isFile() || readFileSync(path, 'utf8') !== original)
      throw Error('Config changed. Try again.');
    const backup = path + '.before-rws-' + nonce;
    writeFileSync(backup, original, { flag: 'wx', mode: 0o600 });
    console.log('Backup saved at ' + backup);
    const pending = path + '.' + nonce;
    writeFileSync(pending, candidate, { flag: 'wx', mode: 0o600 });
    renameSync(pending, path);
  } else writeFileSync(path, candidate, { flag: 'wx', mode: 0o600 });
  console.log(
    'Saved ' + path + '. Reload Config in Rex when ready. This activates all pending file changes.',
  );
}
if (import.meta.main)
  try {
    run();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
