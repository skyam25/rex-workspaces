# Bring a Herdr workspace into Rex

Import a snapshot of one workspace at a time. Both tools continue to use the same project directory. Each keeps its own workspace state.

1. Run `rws import --preview` to list the available Herdr IDs, project folders and archive flags. Preview reads manifests directly, so it does not trigger Herdr's pruning routine.
2. Run `rws import HWS_ID --json` with the chosen Herdr ID. Check the new `id`, `archived` and `importWarnings` fields.
3. Run `rws context ID` with the **new** ID to check the current note, decisions, open tasks and outputs. Use `rws restore ID` if the original workspace was archived.
4. Use `rws open ID` to start a Rex session. Existing Herdr terminals keep running separately.

Both import commands accept `--root PATH` for another trusted HWS state directory. The default is `$HWS_HOME` or `~/.local/state/herdr-workspaces`. Rex Workspaces stores its own database and copied files under `$RWS_HOME` or `~/.local/state/rex-workspaces`. Use separate state directories. Keep the entire Rex state directory together when making a backup.

## What carries over

| From Herdr | In Rex Workspaces |
| --- | --- |
| Name, folder, instructions, archive flag | A separate workspace linked to the original project |
| Current note | An editable snapshot, including place overrides in a workspace or state settings |
| Herdr decision log | Dated entries with IDs, reasons, references and replacement notes |
| Tasks | Title, status, notes, report and reply text. Archived tasks are retained under `source.archivedTasks` |
| Local artifacts | Independent copies. Recognized review, page, question, board and note bundles are expanded into individual files |
| Previous sessions | Searchable historical references under `source.sessions`. No terminal or delivery permissions transfer |

The import uses the original state directory's resolved path and workspace ID for identity. Running it again returns the first copy and keeps later edits. It does not synchronize changes from Herdr.

## Limits

- The source must use HWS workspace format v1. If the project moved, supply its new location with `--folder PATH` on the first import. Relative paths within the old project are resolved there. For standalone items, choose a project folder explicitly. Repeating an import keeps the first copy and its folder. Keep a throwaway in Herdr before importing it.
- This imports registered artifacts and project memory. It leaves ordinary project files, untracked work, scratch folders, open surface drafts, external decision logs and conversation transcripts in place.
- Malformed manifests and task boards stop the import. Check `importWarnings` for skipped files, unsupported decision formats and places owned by other tools. Web links are never fetched. Files outside the project, workspace home or allowed HWS state folders are skipped.
- File copies exclude symlinks and hidden bundle entries. Each artifact file is limited to 64 MiB. The importer caps a workspace at 500 files and 256 MiB total, with up to four nested bundle directories. Its manifest, settings, task list and memory files are each limited to 8 MiB.
- Workspace search indexes metadata, task details, decisions, notes, review comments, agent IDs and output titles on demand. It does not index original HWS conversations. Under Agents, choose an imported reference to read recent local messages when one matching transcript exists. The CLI equivalents are `rws history ID` and `rws history ID THREAD`. Historical records cannot receive input.

See [import and persistence tests](../test/store.test.mjs) and [CLI checks](../test/cli.test.mjs) for examples using synthetic data.
