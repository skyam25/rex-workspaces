# Test handoff · December 24, 2026

[Project continuity verification](PROJECT-QA.md) covers the Project dashboard, registered conversations, live sources and multi-folder Rex launches.

Tested on macOS 27.3.1, Node 26.15.0, pnpm 12.29.0, Python 3.13 and Playwright with cached Chromium headless shell build 1255. All workflow checks used synthetic records and isolated state. The CLI checked the running Mac server in read-only mode. Import preview read the available manifest metadata without migrating real work.

| Check | Result and evidence |
| --- | --- |
| `pnpm test` | 32 passed, zero skipped. [CLI](../test/cli.test.mjs), [store and import](../test/store.test.mjs), [Rex adapter](../test/rex.test.mjs), [palette](../test/palette.test.mjs), [panel](../test/panel.test.mjs), [reviews](../test/reviews.test.mjs) and [HTTP and transcript checks](../test/companion.test.mjs) |
| `python3 test/panel-pty.py` | [Real pseudo-terminal](../test/panel-pty.py) passed navigation, status writes, paste handling, quit and TTY restoration |
| [Browser workflow](../test/browser.py) | Passed [welcome](evidence/welcome.png), [tasks](evidence/tasks.png), board edits, [390px navigation](evidence/phone.png), [line comments](evidence/review.png), review reload, answers, sketch undo/redo, file download, decisions, search, moved archive import, restore and read-only history filtering |
| [Rex server integration](REX.md#adapter-test-handoff) | Separate test servers on private sockets. Stable 1.0.1 API 31 and preview 1.1.0-preview.2 API 64 from Mac app 1.0.2 build 2512. Verified the preview DMG with the installed Sparkle key and verified the mounted app signature. Native file browser and viewer block creation passed on preview. A simulated idle reporter accepted exactly the expected bracketed draft without Return. |
| [Palette installer](../integrations/palette.mjs) | Dry runs against the saved configuration validated 302 bindings and 11 modes. Applied six stable actions to a scratch copy, upgraded to eight preview actions, removed them and compared the result byte for byte. Existing Mac config and agent hooks were left untouched. |
| [Mac launcher](../Rex%20Workspaces.command) | Passed zsh syntax validation. Its CLI server path ran in browser QA. Finder launch and automatic browser opening were not exercised. |

Initial failures included a sandbox restriction on local listening and a browser selector that treated a select control's options as its label. Reran with loopback permission and a scoped control selector. Both passed. The test server in the browser fixtures deliberately has Rex offline. Only the separate adapter checks used Rex.

No live agent messages, real account hook installation, native Mac interactive palette clicks, actual work imports, remote clients, Linux desktop or preview application replacement were tested. The draft check used a synthetic foreground process. Verify the actual agent's status report and inspect the pasted draft in Rex before submitting. A real process can exit between verification and input.

See [import limits](IMPORT.md), [terminal controls](PANEL.md) and [review behavior](REVIEWS.md).


## Installed workspace check · December 24, 2026

On macOS 27.3.1 the installed Mac app reported 1.0.2 build 2512. The live local server reported 1.0.1 API 31 and three sessions at installation. The [CLI](../bin/rws) was linked into the user's local bin directory. The [palette installer](../integrations/palette.mjs) backed up the previous config, then Rex loaded all eight RWS actions and reported 302 bindings, 11 modes and no keymap errors. Removing the managed section in memory reproduced the original config exactly.

Verified the installed dashboard HTML, JS, CSS, authenticated list and server status using a temporary loopback listener. Verified the [hook](../integrations/session-start.mjs) exits normally outside a managed workspace. The Codex config kept its existing entries and gained one SessionStart entry, without changing hook trust. The launcher smoke check stopped its listener. No project data was imported.

Claude Code was absent. Live agent startup and actual messages were skipped. The two file actions require the preview server. See [the adapter checks](REX.md#adapter-test-handoff) for isolated preview results.

## Palette dry run and folder navigation · December 24, 2026

On macOS with Node 26.15, pnpm 12.29 and Rex for Mac 1.0.2 preview build 2512, the original open action failed against an empty workspace list. The running 1.0.1 server lacked preview file blocks and the Mac lacked Claude Code. The [updated actions](../rex/rws.lua) now offer first-workspace creation, file navigation and explicit handling of missing tools.

- The [runtime dry run](../test/palette-runtime.py) passed all eight actions on private 1.0.1 and 1.1.0-preview.2 servers, including the installed combination of the preview CLI with 1.0.1. Real Rex Lua, helper execution, session creation, a split panel, repeated panel focus, file display, terminal launches and a dashboard HTTP response ran against synthetic data. Scripted answers and a recorded session selection replaced the Mac UI in these tests. Agent executables and the browser opener were stubs. No login, agent messages or actual desktop tab switch were tested.
- The installed config passed with eight actions, 302 bindings and 11 modes. Hot reload preserved the running server. The Mac palette showed all eight results. The first New workspace attempt returned to the terminal. A standalone CLI prompt reported unsupported and a short registered CLI probe timed out. On retry from the Mac palette, the project list, Parent folder, manual path and Use this folder appeared. The list remained visible after reconnecting the UI tool. Cancelled with Escape. Zero RWS records before and after. Full native creation was skipped to keep the live store empty.
- All 32 Node tests passed. The [panel PTY test](../test/panel-pty.py) passed task creation, status changes, paste controls, navigation and terminal restoration. The [browser test](../test/browser.py) passed folder navigation, name suggestions, custom name preservation and the remaining workflows. An initial selector matched the Archive button behind the modal. Scoping it to the dialog fixed the test. See the [folder picker screenshot](evidence/folder-picker.png).

## Codex availability fix · December 24, 2026

On macOS, the old palette helper returned false for an installed Codex when PATH was limited to /usr/bin:/bin:/usr/sbin:/sbin. Previous fixture tests exposed a stub on PATH and replaced the launch command, masking this failure. The [helper](../integrations/action.mjs) and [Rex launcher](../rex/adapter.mjs) now share executable discovery. With that same minimal PATH the installed helper returned true for Codex and false for the absent Claude CLI.

- All 33 Node tests passed, including [executable selection](../test/rex.test.mjs). The [isolated palette suite](../test/palette-runtime.py) passed on both 1.0.1 with preview CLI and 1.1.0-preview.2. It now exercises production lookup and launch without editing the adapter. With RWS_SMOKE_CODEX=1 the installed Homebrew Codex 0.180.0 reached its sign-in screen on the 1.0.1 test server with a disposable HOME and CODEX_HOME. No sign-in, prompt or agent message was sent. Claude, browser opening and preview-server Codex used fixtures.
- The Mac palette closed during initial UI checks. Retrying with a focus check showed RWS · Launch Codex followed by New workspace. Cancelled with Escape before creating a record. No live server restart or config change was needed. The palette installer dry run verified eight actions, 302 bindings and 11 modes.

## Rex picker navigation · December 24, 2026

macOS, Node 26.15, pnpm 12.29 and Rex for Mac 1.0.2 preview. All 36 Node tests passed, including [folder and file navigation](../test/picker.test.mjs). The [Lua runtime checks](../test/palette-runtime.py) passed all eight actions on isolated 1.0.1 and 1.1.0-preview.2 servers with scripted UI, agents and browser opening. These included up-level navigation, locations, path entry, cancellation and the workspace file boundary.

Applied the managed [Lua picker](../rex/rws.lua) with an init.lua backup. Rex reloaded eight actions, 302 bindings and 11 modes. The Mac palette lost focus during initial automation. Retrying directly opened the target folder, showed seven child folders under two controls, and confirmed Go to folder, Home, Projects, path entry and Escape back to the same folder. Dismissed without creating a workspace. The file picker used isolated fixtures only. No live session restart or real agent launch. The private [comparison preview](../.rws/navigation.png) combines the supplied screenshot with an HTML rendering of the verified picker data. It is stored outside version control.

## Folder navigator · December 24, 2026

On macOS with Node 26.15.0 and pnpm 12.29.0, all 40 Node tests passed, including [folder grouping, offline hosts, distinct panes and narrow output](../test/tabs.test.mjs). The [PTY check](../test/panel-pty.py) passed. Initial sandbox runs blocked loopback and the disposable socket. Both passed with access. The first runtime checks exposed a fixture targeting error and a shared tab name hiding the pane label. Both were corrected.

The [scripted palette run](../test/palette-runtime.py) on a private Rex 1.1.0-preview.2 server passed all ten actions, including left split creation and reuse, refresh, cancellation, exact pane focus and a JSON snapshot. The live 1.0.1 server returned local and remote pane metadata, including a Windows working folder. Unreachable hosts remained separate from empty hosts. The [installed palette](../rex/rws.lua) reloaded without diagnostics, preserving 302 bindings and 11 modes. Both new actions appeared in the Mac palette. The window changed during the interactive picker check. Live cross-host selection and live layout changes were skipped. The browser suite was not rerun for this terminal-only change. No live host listings or terminal output are included in the repository.

## Native sidebar correction · December 24, 2026

On macOS with Node 26.15, pnpm 12.29 and Rex for Mac 1.0.2 preview, the original folder command opened an extra terminal. The [replacement](../rex/rws.lua) updates existing tab names. [Label tests](../test/labels.test.mjs) covered automatic and manual names, restore after a folder change, duplicate paths, control characters and the title length limit. The [isolated runtime test](../test/palette-runtime.py) on Rex 1.1.0-preview.2 verified cancellation, refresh twice and restore with identical pane layouts and focus. All checks passed.

On the live 1.0.1 server, the workspace tab displayed its working folder and previous title in the existing macOS Sidebar Tabs list. The original two panes and focus were unchanged. The palette reloaded without diagnostics. The live action used a scripted choice. Other sessions, remote tab renames and browser UI testing were skipped. Labels refresh on request.
