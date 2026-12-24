# Rex integration

RWS works with the Rex server on the computer that holds the project folder. Start Rex for Mac before opening a workspace. Run `node bin/rws doctor` to check the connection. The CLI uses the bundled Mac binary when present and otherwise looks for `rex` on PATH. Set `RWS_REX` to an absolute binary path for a different installation. Every command disables autostart. Remote Rex clients can display existing sessions, but launching the companion browser opens it on the server machine. Only the folder navigator queries other configured Rex hosts. Workspace creation, agent tracking and draft delivery stay local.

## Open a project

```sh
node bin/rws new "Example" --folder /absolute/project/path
node bin/rws open Example
node bin/rws launch Example claude
node bin/rws launch Example codex
```

Open creates a persistent session or reuses the exact saved ID. A new terminal starts in the project folder. Agent discovery and launch share an executable lookup. RWS checks absolute PATH entries, ~/.local/bin, /opt/homebrew/bin on macOS and /usr/local/bin. A direct CLI launch can also fall back to the Rex login shell. Select the session in Rex with ⌘K. The palette actions below also ask the invoking client to select it. Check the new tab for startup or sign-in errors. Receiving a block ID alone doesn't indicate the agent is ready. Codex needs support for `--no-daemon` so that each agent inherits the right block.

## Install the palette

From the project directory, run `pnpm palette` for a dry run. The installer validates a candidate copy of init.lua against the installed Rex CLI. It adds no key shortcuts. Configurations that load adjacent modules may require the manual method below because the dry run uses an isolated directory.

- On stable, use `pnpm palette --apply` for eight actions.
- For the two extra file actions on either Mac server, use `pnpm palette --preview --apply` for ten. Running it again updates the managed section.
- Use `pnpm palette --remove --apply` to remove that section. A changed section is left alone.
- The installer saves a backup of an existing regular config and prints its location before changing it. It leaves Claude and Codex settings alone. Choose **Reload Config** in Rex to activate the **entire** configuration, including any pending shortcut changes. Run `rex actions` in Rex to check for the RWS actions.

## Find a tab by working folder

From a local terminal on the Mac, press ⌘⇧P and choose **RWS · Tabs by folder…**. Filter the list and press Return to focus a pane. Rows show the host, folder, foreground program, available title, session and tab.pane position. The picker checks the server instance, session, tab and pane again before focusing. Choose **Refresh folders** to get a new snapshot. A session switch also changes its active tab for other clients following that session.

**RWS · Sidebar folders…** → **Show or refresh folders** prefixes the current session’s existing tab names with working directories. A tab with multiple panes lists distinct folders with the focused pane first. The original pane layout, focus and host grouping stay intact. Tab names are shared with other Rex clients viewing the same session. These labels are snapshots. Run the command again after changing directories, opening tabs or switching programs.

Choose **Restore tab names** to remove the prefixes and return to the previous custom names or Rex’s automatic titles. Restore skips tabs you renamed since the last refresh. RWS keeps the original and applied names in private files under `RWS_HOME/sidebar` on the Mac that applied the labels. Use the same Mac and state directory to restore them. Tabs without a foreground directory are skipped.

For a separate live terminal view, run `rws tabs`. It refreshes every 15 seconds. Use ↑ and ↓ to scroll, **r** to retry unavailable hosts and **q** to quit. Piping the output or adding `--json` takes one snapshot. This feature contacts your configured Rex hosts through the CLI and reads metadata across sessions, including unmanaged tabs. It needs no workspace, agent hooks or terminal text capture. Use it on trusted hosts. The list can contain private paths and conversation titles.

The folder comes from the foreground process. A fallback directory marked **Reported** is the last path reported by the terminal and may be stale. Some panes, including non-terminal blocks, have no directory. Activity appears when the foreground program reports it. A working directory does not describe an agent’s filesystem permissions.

## Manual palette and optional session tracking

Skip the manual Lua step if you used the installer. You can still use the printed hooks.

Run one of the following from the project's final location. Both print instructions without changing configuration.

```sh
node integrations/setup.mjs
node integrations/setup.mjs --preview
```

1. Use the printed link command to place [rws.lua](../rex/rws.lua) beside your Rex config. Append the printed `require` line once to `init.lua`. Preserve your existing modes and bindings. Run `rex config check` and then `rex config reload` on the same host. If Node or this project moves, regenerate the paths.
2. Press ⌘⇧P and search for RWS. In addition to the folder navigator, the original actions create or reopen a workspace, start either agent, or open the terminal panel or browser dashboard. Closing the dashboard's server tab ends that dashboard. **New workspace** starts at ~/Projects when available, or at Home. The header shows the parent and current folder. Type to filter, open a folder with Return, then select **Use this folder** and confirm the suggested name. Choose **↑ Up to** to go up one level. **Go to folder…** lists Home, Projects, ancestors and manual path entry. Escape backs out of a jump before dismissing the picker. Other actions also offer workspace creation when the list is empty. New and Open start a fresh Rex session with a shell and a task panel when needed. **Open terminal panel** reuses that workspace’s managed panel. Each dashboard request runs in its own tab. Missing agent commands offer Cancel and an explicit alternative when available.
3. With `--preview`, you also get **Browse project files** and **View project file**. With matching preview blocks, Rex opens a native file browser or viewer. With the older server, the palette lists project files and opens the selection in a restricted terminal pager. Both file picker paths use the same breadcrumb and compact parent row. Navigation stops at the project root. Press **q** to exit. Viewer files must resolve inside the workspace. The picker hides dotfiles and lists up to 1,500 entries per folder. Enter a path to reach other items.
4. To track conversations, append only the printed hook object to each chosen agent's `hooks.SessionStart` array. Keep other hooks intact. Review Codex changes with `/hooks`, then start a new session. [The hook](../integrations/session-start.mjs) skips subagents and requires both `REX_BLOCK` and `RWS_WORKSPACE`. Existing windows opened directly in Rex may lack the latter. Use the launcher or register manually.

```sh
node bin/rws register --workspace Example --tool claude --thread THREAD_ID --block FULL_BLOCK_ID
node bin/rws agents Example
```

Use the actual agent conversation ID and the complete block ID in its RWS workspace session. A new registration invalidates previous review targets in that block. Re-register after restarting the Rex server or switching conversation when hooks are disabled.

To remove the integration, remove only these hook objects and the `require` line, reload Rex config, then unlink the RWS module if you created its symlink.

## Feedback and screen reading

The [adapter](../rex/adapter.mjs) checks the latest registration, host and server instance, exact session and block, and foreground agent process name and PID. Screen capture returns visible terminal text up to a 32 KiB response budget. A draft also requires one idle program status owned by that same foreground process plus bracketed paste mode. Unknown, blocked or busy agents require manual copy. Rex cannot verify conversation changes that don't fire a registration hook.

Drafts use one bracketed paste without Return. Line breaks become visible ↵ separators and tabs become spaces. Terminal control input is rejected. Rex 1.0.1 lacks a conditional write tied to a PID, and the process can still change between checking and pasting. Check the destination and any pre-existing text before pressing Return. If a write times out, inspect the terminal before trying again.

See [Rex custom actions](https://www.superlogical.com/rex/docs/customize/actions), [picker controls](https://www.superlogical.com/rex/docs/customize/custom-ui) and [preview release notes](https://www.superlogical.com/rex/changelog).

## Adapter test handoff

December 24, 2026. macOS 27.3.1, Node 26.15.0. [Five regression tests](../test/rex.test.mjs) passed with `node --test test/rex.test.mjs`. They cover exact targeting, stale registrations, control characters, hook filtering, and preview path checks.

Live checks used private Unix sockets, temporary home directories and configuration, and disabled session restoration. Each disposable server stopped after the checks.

| Check | Stable server 1.0.1, API 31 | Preview server 1.1.0-preview.2, API 64 |
| --- | --- | --- |
| Load generated Lua module and list actions | 6 actions | 8 actions |
| Reuse session, resolve full block ID, refuse /bin/cat registration | Passed | Passed |
| Capture screen of synthetic idle agent, read exact draft bytes with no Return | Passed | Passed |
| Open native browser and viewer through [palette helper](../integrations/action.mjs) and list live block flavors | Unsupported | Passed |

The synthetic PTY reporter emitted an idle OSC 7501 status and enabled bracketed paste. Screen capture returned `SYNTHETIC IDLE`. Its input contained a bracketed draft with an ↵ separator and no submit key. The preview block list showed `com.superlogical.fs.browser` and `com.superlogical.viewer.file` alongside the shell. An initial stable probe rejected the newer terminal input method. The adapter uses the verified write method instead. The QA path was too long for forwarded SSH agent sockets, which were unused. No hook installation, actual agent interaction, Mac palette clicks or remote machine checks in this pass.
