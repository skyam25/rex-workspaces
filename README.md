# Rex Workspaces

Keep project context, tasks, agent conversations and review feedback together. Rex owns the terminals. A local CLI, a keyboard-driven panel and a browser companion share a private SQLite workspace store.

![Project sources and working folders](docs/evidence/project.png)

## Open the dashboard

On macOS, double-click **Rex Workspaces.command** or run the following from this folder with Node.js 26 or newer.

```sh
./bin/rws dashboard --open
```

The server binds to 127.0.0.1 on an available port. Keep that terminal open and press Ctrl+C to stop it. Each private link grants access to the local companion and its actions. Keep it to yourself. No packages are required at runtime. With pnpm 12.29.0, `pnpm start` starts the same dashboard.

1. Choose **New workspace** and use **Browse…** to select an existing project folder, or choose **Import from Herdr**. Imports create a separate snapshot. For moved projects, choose the replacement folder on the first import. Archived projects stay archived until you choose **Restore**.
2. Choose **Open in Rex**. A new session is created when needed. Select it in Rex with ⌘K. The browser remains usable for notes, tasks and reviews while Rex is offline.
3. Use **Project** to attach working folders, track sources and revisit conversations. ⌘K searches workspace metadata. **Memory** has the current note and decisions. **Tasks** offers an optional list or board. **Outputs** saves independent copies.
4. Choose **Reviews** to comment on text, answer a question or draw a sketch. **Done** creates feedback. Copy it or, for a verified recipient, paste a draft and check the result in Rex before pressing Return.
5. Open **Agents** to launch Claude Code or Codex. Enable optional session hooks for automatic registration. Registered conversations support recent local transcript filtering and on-demand terminal capture. Imported conversations are read-only.

## Keep related work together

In **Project**, choose **Attach folder** to link another local directory. **Launch agent** can start Claude or Codex in either folder in the same Rex session. Detaching a folder leaves its files and running processes alone. The original folder remains the default for relative paths, file browsing, snapshots and reviews.

Use **Track source** for a local file or an HTTP(S) link. A project can start with one rough note. You can come back later without creating a task, writing a session summary or reorganizing folders.

1. **Capture a decision once.** Save meeting notes as a tracked text file or paste them into the current note. Open **Project → Review suggestions**. A line like “Decision: Invite five pilot teams” can become a scoped decision with a citation. Choose whether to replace an earlier decision or keep both. **Memory** keeps the history. To record a decision directly, choose **Memory → Decision**.
2. **Find work you can reuse.** Possible duplicates show why they matched. Mark intentional reuse as related, dismiss a match, or keep one and park the other. **Park in history** is reversible. Open a tracked source and choose **Read source** for supported local text. Use **Link to source** on a conversation message to record where someone produced, reviewed or informed the work.
3. **Follow changes.** Use **Track related source** to connect a deck to its PRD. Use **Manage inputs** to add the metric definition and label the slide that relies on it. Refresh Project to see what changed. Acknowledging the PRD leaves the deck flagged until you review it too. **Mark delivered** pauses input warnings. **Return to draft** checks those inputs again. Use **Outputs** if you need a preserved copy.
4. **Resume across agents.** Open **Project → Session context → Preview**. Enable automatic context once per project if you want the installed SessionStart hook to share the brief with managed Claude Code and Codex sessions. Sharing starts off. A brief can include a note excerpt, accepted decisions, scopes, source titles and change warnings. Check the preview before sharing a project with another agent. Run `rws brief . "interview agenda"` to focus on a different question at any time.

Analysis runs locally over the current note and explicitly tracked text. Links are never fetched. Avoid private tokens in URLs. No Slack or Granola integration is required. See the [scope, limits and examples](docs/WORKSPACE-REQUIREMENTS.md#local-project-memory) and [verification notes](docs/PROJECT-QA.md).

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
rws folder Atlas attach ~/Projects/analytics
rws launch Atlas codex --folder ~/Projects/analytics
rws source Atlas track docs/requirements.md --kind PRD --scope "Pilot eligibility"
# Use the returned source ID for the deck's origin.
rws source Atlas track docs/briefing.pdf --from SOURCE_ID --relation derived
rws source Atlas list
rws source Atlas input DECK_ID --from METRIC_ID --section "Slide 3"
rws insights Atlas
rws proposal Atlas accept CANDIDATE --scope "Canada pilot" --replaces PREVIOUS_DECISION_ID
rws duplicate Atlas related MATCH
rws brief Atlas "leadership deck"
rws conversations Atlas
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
