# Rex integration

RWS works with the Rex server on the computer that holds the project folder. Start Rex for Mac before opening a workspace. Run `node bin/rws doctor` to check the connection. The CLI uses the bundled Mac binary when present and otherwise looks for `rex` on PATH. Set `RWS_REX` to an absolute binary path for a different installation. Every command disables autostart. Remote Rex clients can display existing sessions, but launching the companion browser opens it on the server machine. Only the folder navigator queries other configured Rex hosts. Workspace creation, agent tracking and draft delivery stay local.

## Open a project

```sh
node bin/rws new "Example" --folder /absolute/project/path
node bin/rws open Example
node bin/rws launch Example claude
node bin/rws launch Example codex
```

Open creates a persistent session or reuses the exact saved ID. A new terminal starts in the project folder. Agent discovery and launch share an executable lookup. RWS checks absolute PATH entries, ~/.local/bin, /opt/homebrew/bin on macOS and /usr/local/bin. Launch checks the selected CLI before opening Rex. See [engine configuration](MODELS.md) for Codex, Claude Code, Pi and OpenCode. Select the session in Rex with ⌘K. The palette actions below also ask the invoking client to select it. Check the new tab for startup or sign-in errors. Receiving a block ID alone doesn't indicate the agent is ready. Codex needs support for `--no-daemon` so that each agent inherits the right block.

## Install the palette

From the project directory, run `pnpm palette` for a dry run. The installer validates a candidate copy of init.lua against the installed Rex CLI. Add `--shortcut` to bind Control + Command + J. Later updates preserve the binding unless you pass `--no-shortcut`. Configurations that load adjacent modules may require the manual method below because the dry run uses an isolated directory.

- On stable, use `pnpm palette --apply` for nine base actions.
- For the two extra file actions on either Mac server, use `pnpm palette --preview --apply` for eleven base actions. Running it again updates the managed section.
- Use `pnpm palette --remove --apply` to remove that section. A changed section is left alone.
- The installer saves a backup of an existing regular config and prints its location before changing it. It leaves Claude and Codex settings alone. Choose **Reload Config** in Rex to activate the **entire** configuration, including any pending shortcut changes. Run `rex actions` in Rex to check for the RWS actions.

## Workspace menu

Use `pnpm palette --preview --shortcut --apply` and **Reload Config**. Press **⌃⌘J** or **⌘⇧P → RWS · Workspace menu…** in a local Rex session. [Walk through an example](REX-SESSION-MAP.html). These controls were tested with Rex Server 1.1.0-preview.2 API 64.

| What you want | Choose |
| --- | --- |
| A scratch session, even in a familiar folder | Do nothing, dismiss the menu or pick **Keep standalone**. Opening the picker reads session and folder metadata only. |
| Return to a project from a mixed session | **Open** the suggested project or **Open another workspace…**. Rex switches to that workspace's session and leaves your scratch tabs alone. |
| Use the entire session for a project | **Link this session…**. Review the folders and confirm. A workspace has one current session. Replacing it leaves the former session open. |
| Start a project around existing work | **Create workspace from this session…**. Choose one folder and confirm the name and link. Other pane folders stay separate. |
| Bring one tab over | **Move this tab to a workspace…**. Check every pane and folder. Rex transfers the whole tab, including unrelated splits. Moving the last tab can leave the original session empty. |
| See project details while working | **Show project panel** returns to its existing tab or opens a right split. It stays in that tab. Press **0** for Project, **o** for the dashboard, **c** for catch-up, **1** for tasks or **q** to quit. |
| Find the project later | **Rename Rex session…** changes the sidebar name. **Sidebar folders…** can label tabs. **Show activity by session** uses Rex's own activity view. Rex has no custom RWS badge here. |
| Remove the association | **Unlink this session…** keeps project records and running tabs. It removes active agent and view targets. The dashboard also offers **Project → Manage link** or **Link session**, including removal of a missing link. |

Linking does not import chats, change folder history settings or enable automatic context. A separately connected Codex history folder can still include chats from standalone sessions in that folder. Leave folder history off when that distinction matters. Moved processes retain their original environment. Start a fresh agent from the workspace menu to use the new project's settings. Old dashboards and panels still display their original workspace.

In a Rex terminal with `REX_BLOCK`, `rws current` and the dot argument use the session link. A standalone session needs an explicit workspace name or ID. An isolated agent without socket access can use its explicitly supplied launch scope while the saved session still matches. Outside Rex, an explicit launch workspace or a unique exact folder match still works.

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


## Browser panes on Mac

The inline Chrome dashboard targets 60 FPS with a 14 MB/s fallback budget for local terminal output. Reopen an existing dashboard to pick up the setting. The [measurements and overrides](REX-NATIVE.md) cover this dashboard only. General browser panes keep their own settings.

Scroll vertically in the dashboard. Hold **Shift** while scrolling to move sideways on a wide board. Links to other sites retain Chrome Pane's normal scrolling.

The installer detects two optional helpers. With both present, the preview configuration registers twelve RWS actions plus **Open Browser Pane** and **Open Browser Tab**. Existing keyboard bindings stay intact. Run these from a local Rex tab with **⌘⇧P**.

- **RWS · Open dashboard in Rex…** focuses the saved dashboard tab when its terminal and process still match. Otherwise it opens a new private dashboard in a workspace tab. When Chrome Pane is installed, the [dashboard viewer](../integrations/dashboard-view.mjs) draws directly into the terminal, keeps the full pane height and hides the address bar on the dashboard. Opening an outside source brings back browser controls. Ctrl+Q exits the viewer. Closing the tab stops the local server. On Macs with only RexWeb, the launcher still uses the WebKit overlay. **RWS · Open dashboard in external browser…** remains available. Inside a fresh local Rex terminal, use `rws dashboard --rexweb` for the same in-app view without selecting a project.
- **RWS · Open Chrome development pane…** asks for a URL and a workspace. Run the project's dev server first. Each pane starts its own headless Google Chrome with a temporary profile and loopback debugging port. Avoid entering sensitive credentials. Closing the viewer normally discards its profile. Your everyday Chrome tabs, extension bridge and logins are excluded. Use Ctrl+L for the address bar, Ctrl+T for tabs and Ctrl+Q to exit.
- **Open Browser Pane** opens a split and **Open Browser Tab** opens a tab. These two general browsing commands try RexWeb first. WebKit is a separate window aligned over Rex. When it fails to appear within a few seconds the launcher closes that overlay and starts Chrome Pane. Chrome draws real pages via the terminal's image protocol. During a divider drag it scales the cached frame and asks for a fresh layout on release. The optimization applies to a single visible page per viewer, including separate viewers in adjacent Rex splits.

The [launcher](../integrations/web.mjs) uses [RexWeb 1869542](https://github.com/acoyfellow/rexweb/tree/1869542602877d4553a31c5bd1956929fb512c97) and [Chrome Pane 23438c8](https://github.com/jeffarese/chrome-pane/tree/23438c8c2e55fb42452f76d0ab2b6443bb741789) in ~/.local/share/rex-workspaces. Local changes are recorded in the [session lookup patch](../integrations/rexweb-session.patch), [Lua launcher patch](../integrations/rexweb-launcher.patch) and [resize patch](../integrations/chrome-resize.patch). Preserve them on upgrade. RexWeb lives in ~/Applications, its Lua module in ~/.config/rex/rexweb, and the CLI links in ~/.local/bin. The RWS installer loads that module without a shortcut. A palette removal leaves the helpers installed. The raw rexweb CLI uses WebKit alone.
