# Rex Workspaces

Keep project context, tasks, agent conversations and review feedback together. Rex owns the terminals. A local CLI, a keyboard-driven panel and a browser companion share a private SQLite workspace store.

![Task list and project note](docs/evidence/tasks.png)

## Open the dashboard

On macOS, double-click **Rex Workspaces.command** or run the following from this folder with Node.js 26 or newer.

```sh
./bin/rws dashboard --open
```

The server binds to 127.0.0.1 on an available port. Keep that terminal open and press Ctrl+C to stop it. Each private link grants access to the local companion and its actions. Keep it to yourself. No packages are required at runtime. With pnpm 12.29.0, `pnpm start` starts the same dashboard.

1. Choose **New workspace** and use **Browse…** to select an existing project folder, or choose **Import from Herdr**. Imports create a separate snapshot. For moved projects, choose the replacement folder on the first import. Archived projects stay archived until you choose **Restore**.
2. Choose **Open in Rex**. A new session is created when needed. Select it in Rex with ⌘K. The browser remains usable for notes, tasks and reviews while Rex is offline.
3. Add tasks in **List** or **Board**. Use **Memory** for the current project note and decision log. **Outputs** saves independent copies. ⌘K in the dashboard searches the selected workspace.
4. Choose **Reviews** to comment on text, answer a question or draw a sketch. **Done** creates feedback. Copy it or, for a verified recipient, paste a draft and check the result in Rex before pressing Return.
5. Open **Agents** to launch Claude Code or Codex. Enable optional session hooks for automatic registration. Registered conversations support recent local transcript filtering and on-demand terminal capture. Imported conversations are read-only.

## Integrate with Rex

Start Rex for Mac, then run `./bin/rws doctor`. The stable Mac 1.0.1 release supports the eight workspace actions below. Mac 1.0.2 preview build 2512 bundles Rex Server 1.1.0-preview.2 and adds file browsing and viewing.

```sh
pnpm palette                       # validate only
pnpm palette --apply               # stable palette
# Include both file actions, with a fallback on the older server
pnpm palette --preview --apply
```

**Reload Config** in Rex activates the entire file, including other pending changes. Press ⌘⇧P and search for **RWS** to create or open a workspace, launch Claude or Codex, open the terminal panel or start the dashboard. The ten-action install also offers file navigation on 1.0.1 using the palette and a read-only terminal pager. New workspace opens a shell and a task panel. Press **n** in the panel to add a task. To reverse the palette change, run `pnpm palette --remove --apply` and reload the config. Each update backs up an existing configuration.

For Claude and Codex session tracking, run `node integrations/setup.mjs` to print the optional SessionStart entries. If you installed the palette above, skip the printed manual Lua instructions. [Setup, lifecycle and draft safeguards](docs/REX.md)

## See where agents are working

After installing the palette, press **⌘⇧P** in a local Rex terminal.

- **RWS · Sidebar folders…** puts working folders first in the existing sidebar tab names for this session. Choose **Show or refresh folders** after changing directories or **Restore tab names** to undo.
- **RWS · Tabs by folder…** lets you filter panes and jump to a tab without registering a workspace first.

The sidebar uses the selected session. The tab picker reads local and configured remote Rex hosts. Run `rws tabs --json` for a snapshot. [Folder navigator details](docs/REX.md#find-a-tab-by-working-folder)

## CLI

Use `./bin/rws` directly or put this project's bin folder on PATH. Workspace arguments accept an ID, a unique name or a dot inside a managed workspace. Use `--json` in scripts.

```sh
export PATH="$PWD/bin:$PATH"
rws import --preview
rws new Atlas --folder ~/Projects/atlas
rws task Atlas add "Review launch notes" --status waiting
rws decision Atlas "Keep the existing CLI flags for this release."
rws open Atlas
rws launch Atlas codex
rws panel Atlas
rws review Atlas README.md --open
rws context Atlas
rws help
```

| What you want | Where to look |
| --- | --- |
| Make a copy of an existing workspace | [Import, limits and missing directories](docs/IMPORT.md) |
| Keep an interactive task list beside an agent | [Terminal keyboard controls](docs/PANEL.md) |
| Comment on a draft, ask a question or sketch | [Review guide](docs/REVIEWS.md) · [Screenshot](docs/evidence/review.png) |
| Understand what was checked | [Test handoff](docs/QA.md) |

## Boundaries

- Workspace actions use local Unix-socket Rex sessions. The folder navigator can also list and focus remote panes. A second client may view those terminals. The browser companion stays on the host. No cross-machine delivery, background sync or account setup runs automatically.
- State lives in `~/.local/state/rex-workspaces` or `RWS_HOME`. Use a private directory, separate from HWS. Notes, reviews, drafts and copied artifacts remain on disk in clear text. Back up the entire directory. Project files and HWS records are left in place.
- The terminal panel is a regular terminal program. Custom graphical sidebars, native chat replacement, embedded websites, Excalidraw editing, Herdr docking and automatic Tidy are outside this release. Sketches export as SVG. The transcript reader shows up to 100 recent user and assistant messages from the last 4 MiB of a matching local JSONL log. It does not stream full agent state.
- **Paste draft** needs an idle, registered agent with bracketed paste. A process can still exit between verification and write. No Return is sent. Inspect the destination and any unfinished prompt first.

## Development

Run `pnpm install --frozen-lockfile --prefer-offline` when setting up a worktree. Use `pnpm test` and `python3 test/panel-pty.py` to check the CLI, server and terminal. The optional [browser check](test/browser.py) needs Python Playwright and Chromium. Set `CHROMIUM_BIN` to reuse an available browser and `RWS_EVIDENCE` to an existing directory to record screenshots.

This project builds on Herdr Workspaces' data model and review workflow under the [MIT license](LICENSE). The grouped list and workspace navigation were informed by [Programa](https://mobbin.com/screens/9394113b-b921-4f90-9731-6fea3e12b858) and [ClickUp](https://mobbin.com/screens/bb042db1-ee6c-4f44-8c0a-9af2f6bcf05a) on Mobbin. The application uses original code and icons.
