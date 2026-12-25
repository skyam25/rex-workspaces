# Workspace engines and models

## Catch me up

Choose **Project → Catch me up** and set the engine and mode. Use **Save as workspace default** to retain your choices without starting a session. Starting the review without saving makes a one-time override. A topic in **Focus** always applies to that session alone. It narrows conversation retrieval and tells the agent which subject to prioritize. Other project records stay available. It is not an access restriction.

| Engine | Interactive model | Launch behavior |
| --- | --- | --- |
| Codex | Override, saved catch-up model, Codex review role, then CLI default | Starts without the shared daemon. Existing projects default to Codex and review mode. |
| Claude Code | Model alias or ID, otherwise Claude default | Uses an [interactive initial prompt](https://code.claude.com/docs/en/cli-reference). |
| Pi | Model ID or provider/model, otherwise Pi default | Opens an interactive conversation in the workspace folder. |
| OpenCode | Configure in OpenCode | Uses the standalone interactive client with a prompt. The tested 2.5.1 client has no interactive model flag. |

Model preferences are independent across engines. Clear the model field and save to remove an override for the selected engine. RWS checks for the CLI before opening Rex and never falls back to a different engine. Sign-in, provider permissions and availability of the chosen model remain with each CLI. The selected engine may send context to its provider. Choose an account appropriate for the workspace.

**Brief me only** requests a report with evidence and questions. The agent receives no save schema. The launch sets `RWS_CATCH_UP_MODE=brief`, which blocks `rws catch-up --apply` in that environment. This controls the catch-up workflow only. Normal terminal and agent permissions still apply. **Review and propose updates** instructs the agent to seek approval in chat before applying edits.

The following commands inspect configuration, save a preference, launch once with an optional topic, override the engine once and clear a saved model.

```sh
rws catch-up Harbor config
rws catch-up Harbor config --tool pi --mode brief
rws catch-up Harbor --open --focus "weekend coverage"
rws catch-up Harbor --open --tool claude --model sonnet --mode review
rws catch-up Harbor config --clear
```

`rws catch-up Harbor --brief-only --focus "coverage" --json` returns the records without starting an agent. Use the normal launch command for other work, for example `rws launch Harbor opencode` or `rws launch Harbor pi --model provider/model`.

The review engine and the history source are separate. Any of the four engines can inspect the same explicitly connected Codex folder history through RWS. The dashboard reports thread coverage in the review data. Earlier Pi and OpenCode sessions are not imported. SessionStart registration and verified draft delivery remain limited to Codex and Claude Code.

## Codex models by role

Choose a model once for a recurring role in a workspace. The same preference applies in its attached folders. Roles are labels you choose, such as `research`, `design` or `release-review`. Setting one does not create an agent or change the project's sharing settings.

Use the workspace ID from `rws list`, a unique workspace name or `.` inside a managed workspace. For example, in the Harbor workspace, these commands set a preference, list the saved choices and launch a new research session.

```sh
rws model Harbor research gpt-6.1-terra
rws model Harbor
rws launch Harbor codex --role research
```

For a single more demanding review, pass an explicit model. This overrides the saved choice for that launch alone.

```sh
rws launch Harbor codex --role research --model gpt-6.2-sol
```

Remove the preference with `rws model Harbor research --clear`. Launching without a role or with an unconfigured role uses the normal Codex default unless you specify `--model`. Existing sessions continue unchanged. Claude retains its own model settings.

Use lowercase role names of up to 40 characters, starting with a letter and containing only letters, digits, underscores or hyphens. Choose a model ID available to your Codex account. RWS validates the ID's format and passes it to Codex. It does not check account availability or automatically switch to a different model.

The [workspace comparison](LONG-HISTORY.md) covers a single synthetic project. It includes separate results for research, implementation and independent review in the [recorded outputs](evidence/long-history.json).
