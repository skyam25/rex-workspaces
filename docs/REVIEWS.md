# Reviews, questions and sketches

Run `rws list` to find a workspace ID. Use its project directory as the base for document paths.

```sh
rws review WORKSPACE_ID docs/plan.md --open
rws ask WORKSPACE_ID "Which change should we ship first?" --open
rws sketch WORKSPACE_ID "Mobile navigation" --open
```

Each command creates a new draft. Without `--open`, the command prints the review ID and the command to open it later. To revisit a draft, run `rws dashboard WORKSPACE_ID --review REVIEW_ID --open`. Keep the local dashboard process running while editing.

## Working with a draft

- **Document** — Select a line to leave a comment. Choose the line number in a comment to return to the source. Yellow highlights mark commented lines. The document is a snapshot, so another edit to the original file cannot move a comment. Starting a fresh review captures new file changes.
- **Question** — Write a freeform answer to one question.
- **Sketch** — Draw with a mouse, touch or pen. Use the four colors, Undo and Redo, and save a PNG locally. Done also exports an SVG to `$RWS_HOME/sketches/`. The feedback includes its local path, which requires access to the same filesystem.

The companion saves edits after a short pause. **Save draft**, ⌘S or Ctrl+S saves immediately. Wait for **Saved** before closing. A newer save from a different tab blocks a stale write. Copy any outstanding edits before reloading that tab.

## Giving feedback to an agent

**Done** prepares feedback for inspection. **Edit** reopens a ready draft. **Copy feedback** works without an agent and preserves line breaks.

Pass `--agent AGENT_ID` to associate a registered agent at creation. A CLI running in a registered Rex block can also match its own conversation. **Paste draft** checks the original registration and live process before writing. Inspect the destination in Rex and press Return yourself. Rex 1.0.1 receives a single line with ↵ markers for newlines. A pasted draft stays available for copying. When paste fails, inspect the terminal before retrying.

## Storage and limits

Workspace records include the text snapshot and feedback. Use private local storage for sensitive documents. The document reader accepts regular UTF-8 text files in the project, up to 256 KiB and 5,000 lines, or a stored artifact by ID. Markdown headings, bullets, block quotes and code fences get simple styling. Scripts, embedded HTML and external media remain inert text. Each review accepts 150 comments and 16,000 characters of notes. Sketches store up to 500 strokes and 25,000 points in a 960 × 600 coordinate space.

The record contains `id`, `type`, `title`, `status`, `revision`, `notes`, `comments`, `strokes`, `question`, `agentId`, `createdAt` and `updatedAt`. Documents have `path` and `source`. A registered recipient gets a snapshot of its original identity. Finishing adds `feedback` and, for drawings, `sketchPath`. Each save, finish, reopen or paste must carry the latest revision. The state moves from draft to ready to pasted. Only ready can return to draft.

## Design references

The reading column and narrow comments area follow the arrangement in [Slite on Mobbin](https://mobbin.com/screens/b3d6b57e-6d49-4ec3-b3ab-5e75ed439f70). Anchored highlights draw on [Grammarly on Mobbin](https://mobbin.com/screens/b5264390-b634-4292-ab4a-97f3382fa520).

## Test handoff

On macOS 27.3.1 with Node.js 26.15.0, all six [review tests](../test/reviews.test.mjs) and six [companion integration tests](../test/companion.test.mjs) passed with temporary stores and synthetic agent records. Tests covered stale revisions, invalid documents, SVG bounds, recipient checks, transcript filtering, artifact downloads, and request authentication and size. The sandbox initially denied two local listener tests. Both passed with loopback access. No real terminal input, agent submissions or account history were used. Browser interaction checks are tracked separately.
