# Picking up work that started outside RWS

**Keep the project as the durable unit.** Files are often enough when the current answer is written down. A folder can also contain a perfectly plausible draft whose replacement exists only in a conversation. In this test, resuming the newest conversation still missed a launch gate agreed in the middle one.

## What a person does

1. Work in a folder as usual. Write the PRD, keep an unfinished draft, or make a decision in chat.
2. Once, choose the folder in Project. Turn on **Auto-organize** for files and **Connect Codex history** for earlier local sessions. Attach another folder only if needed. Choose which folders to include. A single folder can cover research, meetings, experiments and deliverables.
3. Enable **automatic context** under Session context for managed agents with the SessionStart hook. In a fresh Rex agent session ask for the next deliverable. For example, “Draft a short update for our launch review. What changed and what's blocking launch? Link the evidence.”
4. Inspect the cited threads if the account is unclear. Accept a durable decision only when it merits explicit status. Leave the old draft or delivered deck in place. A changed referenced file can put a dependent draft back in review.

The startup brief directs agents to check connected history for a current plan, update or edit. It contains no conversation excerpts. For a targeted check from a managed terminal, use `rws recall . "recording notice" --json`. The command retrieves selected messages with their thread and turn IDs. `rws brief . "launch"` ranks file references and accepted decisions. Neither command decides which proposal won.

## The session experiment

On macOS, [the runner](../test/folder-recall.py) created two independent copies of the following synthetic history. Each started with a different empty folder. Three real, saved Codex sessions ran sequentially in each folder outside RWS, without Rex session variables or a workspace. No agent was asked to maintain memory.

| Session | What the user recorded | What changed on disk |
| --- | --- | --- |
| 1 | Draft an invite for 80 public workspaces in France. Mobile stays a separate 12-account trial. | Created only `invite.md`. |
| 2 | Replace the web proposal with 23 invite-only teams in Portugal. Privacy must clear the recording notice before launch. | Nothing |
| 3 | Reduce the cap to 17. Measure a second shared list within nine days. A sales suggestion for 120 teams in Spain was unapproved. | Nothing |

The plain and managed pickups used the same folder, prompt, low effort, read-only sandbox and isolated Rex servers. Fresh sessions were ephemeral, with general Codex memory reads disabled to isolate the files and the folder-specific history. **This does not measure native global memory, manual search across multiple threads, or every Codex interface.** No accepted decisions, links, hierarchy or notes were supplied to RWS. All three prior threads were matched by exact folder after connecting. The launch prompt never mentioned history, RWS or recall.

| Pickup | Observed result |
| --- | --- |
| Fresh, files only | Neither model recovered 17, the success measure or the privacy gate. With an explicit pickup request, Sol qualified the draft and Luna stopped without inspecting it. With a launch request, both reported the old proposal. |
| Native Codex resume of session 3, Sol | Recovered 17, Portugal, the metric and the rejected suggestion. Lacked the invite-only restriction, intermediate 23 and privacy gate from session 2. |
| RWS, explicit request for history | Sol and Luna both recovered the decisions and cited sessions 2 and 3. |
| RWS, ordinary launch request, initial attempt | Both skipped recall and relied on the draft. Making the command available was insufficient. |
| Same request, explicit startup instruction to check evidence | Both checked. Sol was correct. Luna misread the confirmed 17 as another proposal. |
| Same request, user statements in sequence and clearer revision guidance | Both independently called recall and cited sessions 2 and 3. Each reported the approved 17, eligibility, success measure, privacy gate, stale draft, rejected proposal and unaffected mobile trial. |

See the [explicit pickup and native resume](evidence/folder-recall.json), [initial launch responses](evidence/launch-update.json), [guidance change](evidence/launch-update-retry.json) and [final responses](evidence/launch-update-final.json). Plain controls in the latter three files are the same two runs. Thread numbers replace real IDs. Citation targets were checked against the original session IDs, without testing whether a client opens generated deep links.

| Final launch request | Plain elapsed | Managed elapsed | Estimated managed credits |
| --- | ---: | ---: | ---: |
| Sol | 11.72 s | 12.50 s | 0.494 |
| Luna | 9.57 s | 16.01 s | 0.029 |

Estimates use reported token categories and the [OpenAI Standard credit rates](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) recorded with the results. They are not billed amounts. Different cache hits and generated answers affect the comparison. Luna cost less here. Sol handled mixed decisions and proposals more consistently during iteration. The final case was used to tune the guidance. One run per model per revision cannot establish a reliable success rate on new projects.

## When the answer was already in files

A [second runner](../test/messy_workspace.py) used 114 unsorted product files, two implementation files and two later product records. Each model worked once in each condition with concurrent product and research sessions, then a developer in the sibling folder. The signed correction to 30 teams arrived between sessions alongside a newer unapproved proposal.

| Model and condition | Checks passed | Elapsed across roles | Estimated credits |
| --- | ---: | ---: | ---: |
| Sol, plain | 12/12 | 62.38 s | 3.458 |
| Sol, RWS | 12/12 | 54.16 s | 3.711 |
| Luna, plain | 10/12 | 87.00 s | 0.331 |
| Luna, RWS | 11/12 | 73.90 s | 0.289 |

All four runs edited the intended files, preserved the snapshot, applied the new cap and reported 15/25 activated teams. Both Luna handoffs missed the separate growth proposal. Plain Luna encoded six days for days 0 through 5 inclusive. The fixture expected five and did not define the configuration field precisely enough to interpret this as a clear reasoning error. These are [fixture checks and answers](evidence/messy-workspace.json), not independent trials per check.

RWS discovered all 116 product files, grouped the sources and found the correction at agent startup before a dashboard refresh. It flagged the presentation's PRD reference after edits. Repeated minutes initially crowded the related PRDs out of the top ten. Prioritizing comparable deliverables put the pair first on both saved edits in the portable matcher. The original runs retain the misses. The new local diagnostic appears alongside the older one in the evidence. A [separate regression](evidence/late-source.json) also verified the decision at source 185 in both startup and focused briefs.

## Limits and reproduction

Discovery runs on access. It does not watch other projects or fetch Slack or Granola. File grouping uses local rules and explicit references. Existing local Codex history requires accessible metadata and transcripts for the exact approved working directories. The [limits](WORKSPACE-REQUIREMENTS.md#what-is-automatic-and-what-needs-a-choice) matter for long sessions. An agent can still omit a lookup or misinterpret a source. Keep the original citations.

To repeat, use a fresh disposable directory with a working Codex account, installed SessionStart hook and Rex binary. The history step creates three real saved threads. Run `python3 -B test/folder-recall.py DIR history`, then `plain` and `workspace` with both the default Sol and `--model gpt-6-luna`. Run `resume` last, since it can append to the last saved conversation, then `results`. For the ordinary request use a second fresh directory, pass `--natural` on every step and omit resume. Preserve the sanitized results before removing only the test threads and scratch data.
