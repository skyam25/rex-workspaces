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

## Local project memory · December 24, 2026

Verified [P8–P12](WORKSPACE-REQUIREMENTS.md#local-project-memory) on macOS 27.3.1 with Node 26.15.0, pnpm 12.29.0, Python 3.12 and 3.15. The release checks used a fresh export of the Git index. Separate local browser integration work was excluded.

| Check | Outcome |
| --- | --- |
| `pnpm test` | 83 passed, 0 failed and 0 skipped. Includes [cross-folder briefs, input changes, unsafe paths, opt-in and stale reviews](../test/insights.test.mjs), [decision recognition](../test/decisions.test.mjs), [manual replacement](../test/cli.test.mjs), [duplicate matching](../test/similarity.test.mjs) and [source relationships](../test/sources.test.mjs). |
| [Browser workflow](../test/browser.py) | Playwright Chromium passed at 1360 × 880 and 390 × 844. Checked a possible conflict, explicit replacement, current and changed citations, related pairs, parking and restoring, delivered decks, input sections, context preview and both settings. A message link survived a later reply, failed visibly after removal and could be unlinked. Duplicate raw records were readable and could not be linked. [Review suggestions screenshot](evidence/suggestions.png) |
| [Local English model](../integrations/embeddings.swift) | Apple Natural Language returned 512-element vectors for two synthetic sentences. The screenshot confirms that integration ran in the staged dashboard. Portable tests also passed with embeddings disabled. Match examples and controls are synthetic and do not measure accuracy in a real project. |
| [Private Rex startup](../test/project-rex.py) | Passed on 1.1.0-preview.2 API 64 using a private Unix socket, isolated HOME and a sleeping process named claude. Submitted simulated SessionStart JSON to the command hook in that block. Output was empty before opt-in and after disabling. When enabled, additional context exactly matched the CLI preview and included only the accepted claim from the meeting. Both provider identifiers were exercised in Node tests. |
| [Terminal panel](../test/panel-pty.py) and [palette](../test/palette-runtime.py) | PTY navigation, paste, task movement, exit and terminal restoration passed. All ten scripted palette flows passed including native file blocks. |

An initial browser selector also matched an input title. Scoping it to the leading title fixed the test. The cross-folder test exposed an alias mismatch between macOS temporary paths and their canonical paths. Detach now checks the stored path first, then resolves aliases. The reruns passed.

No production workspace settings, hooks or accounts were changed. No external retrieval, remote hosts, live provider startup or evaluation of agent-generated deliverables was performed. Provider processing of additional context depends on installed hooks and provider settings. The tests verify the hook output and registration.
