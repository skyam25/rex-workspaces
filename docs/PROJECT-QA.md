# Project continuity verification · December 24, 2026

Verified the [first release requirements](WORKSPACE-REQUIREMENTS.md#first-release-scope-and-acceptance) using synthetic workspaces on macOS 27.3.1, Node 26.15.0, pnpm 12.29.0 and Python 3.12 / 3.15. The release checks ran against an export of the staged files to isolate unrelated local browser changes.

| Check | Outcome |
| --- | --- |
| `pnpm test` | 56 passed, 0 failed, 0 skipped. Includes [CLI persistence](../test/cli.test.mjs), [source changes, cycles and parking](../test/sources.test.mjs), [conversation recall and backfill](../test/conversations.test.mjs) and [Rex targeting](../test/rex.test.mjs). |
| [Browser workflow](../test/browser.py) | Passed with Playwright and cached Chromium. Checked 1360px and 390px layouts, folder selection, separate PRD and deck review, park, search, restore, detach, imported read-only history and existing dashboard flows. [Screenshot](evidence/project.png) |
| [Terminal panel](../test/panel-pty.py) | Passed navigation, task movement, paste handling, quit and terminal restoration. |
| [Private Rex check](../test/project-rex.py) | Passed on Rex 1.1.0-preview.2 API 64 with a private Unix socket, empty HOME, restoration disabled and a compiled sleeping process standing in for Claude. Confirmed the actual working directory, project session reuse, two historical identities in one block and one remaining registration. Pass a new, short scratch directory as the script argument. |
| [Palette](../test/palette-runtime.py) | All ten scripted palette flows passed on a separate preview server, including native file blocks and stub agent launches. |

The existing Rex 1.0.1 API 31 server was inspected for supported operations and block types. It did not advertise the preview file browser or viewer. No production agent launches, account or hook modifications, external source retrieval, remote hosts, live transcript recovery or semantic comparison of documents were tested. Conversation recall needs a readable, uniquely matching provider log.

The first browser run timed out on the working folder label. Scoping the selector to the control fixed it. A temporary missing module export during integration was resolved before the staged run. Copying a macOS system executable first failed on protected flags and then exited with status 137. The final isolated Rex fixture compiles a minimal local sleeper instead. The staged checks all passed with these fixes.
