# A workspace in a Rex pane

Creating a session with **RWS · New workspace** places the panel on the right. **Open terminal panel** focuses an existing managed panel or opens one. Run `rws panel ID` from a terminal in Rex, or `rws panel .` inside a unique managed project folder. To keep the panel beside your agent, run the following from a Rex terminal with `rws` on PATH. Replace `ID` with an ID from `rws list`.

```sh
rex split --split=right --ratio 32 -- rws panel ID
```

The panel runs as a terminal program on Rex 1.0.1. It reads the local workspace state every 1.5 seconds. It never captures your terminal contents, sends agent input or changes Rex settings.

| Key | Action |
| --- | --- |
| Tab or Shift+Tab | Next or previous view |
| 1, 2, 3, 4 | Tasks, agents, current note, reviews |
| ↑ or ↓, k or j | Move the selection |
| n in Tasks | Add a task. Enter saves, Escape cancels. |
| w, d, t, x | Move the selected task to Waiting, Doing, To do, Done |
| q, Escape, Ctrl+C | Return to the shell |

The highlighted task stays selected after moving it. Moves save immediately. The panel refuses a move if another process changed that task's status or archived the workspace. Archived workspaces are read-only here. In the Agents view, registration records show which sessions were linked. Use Rex Activity to see which processes are still running.

With piped input or output, the command prints the task list once without terminal control codes. Set `NO_COLOR=1` to disable color. Run `python3 test/panel-pty.py` for an isolated keyboard and terminal restoration check on macOS or Linux.

[Programa's grouped rows on Mobbin](https://mobbin.com/screens/9394113b-b921-4f90-9731-6fea3e12b858) informed the section labels and counts. Waiting comes first to surface requests for attention in narrow panes.
