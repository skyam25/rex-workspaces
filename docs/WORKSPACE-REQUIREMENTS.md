# Project continuity in Rex Workspaces

## Outcome

Open a project, ask for the next piece of work, and pick up the original evidence and deliverables across folders and conversations. A project can consist entirely of discovery, analysis or design. A task board, a repository and a developer handoff are optional.

**Operating rule.** Keep one reference to each original. Let different deliverables use it for different purposes. Use sequence to explain how thinking changed. Determine what applies from the decision, its scope and its source.

## What operating a project should feel like

- **Start anywhere.** Choose a home folder, attach research or implementation folders when needed, and start an agent where the work lives. Save an unclassified note or link without creating a task. A meeting can inform several questions.
- **Return through the work.** From the project, find a source, conversation or decision. From an artifact, see what informed it, which other work relies on it, and where there is a conflict. Open the original before requesting a summary.
- **Ask once.** “Prepare a leadership deck” should locate the relevant requirements, definitions and existing slides, then adapt them for this audience. “Update the requirements” should first look for the working PRD. No compulsory filing step.
- **Intervene when the choice matters.** If a meeting clearly changes eligibility for a pilot, use that decision for the pilot and cite it. If the meeting is exploratory or conflicts with a governing policy, show the competing passages and ask one focused question. Carry the resolution forward.
- **Hand off only when useful.** A fresh analyst can start in the data folder. A developer can start later in the repository with relevant decisions, acceptance criteria, unresolved risks and authorized source links. Neither needs the entire chat history.

## Capability boundary

The [Rex session model](https://www.superlogical.com/rex/docs) and the local CLI define execution. RWS owns project identity, references, search and history. Verify the connected server independently of the client version.

| Operation | Available foundation | RWS responsibility and limits |
| --- | --- | --- |
| Group terminals | A Rex session contains windows (tabs) and blocks (panes). The CLI supports listing, inspecting, creating and moving them. | Bind one current local Rex session by exact ID. Keep project data if a block moves, is reused or disappears. Reopening a missing session creates a replacement. A shell is not proof that a conversation resumed. |
| Work across folders | `rex run -s SESSION --cwd DIR --env RWS_WORKSPACE=ID -- …` can launch a tab in a different directory. | Resolve a selected project folder before launching. A folder label or matching path cannot grant delivery rights. Keep local management separate from remote tab navigation. |
| Identify a conversation | Rex exposes terminal process information. The provider supplies the thread ID, via optional Claude or Codex startup hooks or explicit registration. | Separate historical provider/thread identity from the current host, server instance, session, block and process. Revalidate the live target before capture or draft. Never send input via history. |
| Display the project | The checked 1.0.1 server (API 31) offers terminal blocks. The local dashboard also works without Rex. | Use the dashboard for Project and the existing terminal panel for quick access. The checked server did not advertise native file-browser or file-viewer flavors. Probe those features where available. No dependency on a custom native sidebar. |
| Know what changed | A terminal screen is a partial view. Rex has no knowledge of meeting decisions, document authority or provider history. | Use the current note, explicitly tracked sources and registered conversations. Missing, inaccessible or ambiguous information must remain visible as a gap. |

## First release scope and acceptance

| ID | Requirement | Acceptance check |
| --- | --- | --- |
| P1 | Project identity survives folder and terminal changes. | Attach an analysis folder and launch there. The primary folder and project ID stay fixed. Detaching leaves files and history intact. An unlinked launch path is refused. |
| P2 | Keep conversation references independently of live agents. | Register A and B in one block. Both remain discoverable across restarts. Only B can pass live delivery checks. Re-registering B does not duplicate history. Imported history remains read-only. |
| P3 | Distinguish references from preserved copies. | Track a local file in place or save an HTTP(S) link without fetching it. The same identity appears once. Outputs can still store an independent snapshot. |
| P4 | Distinguish reuse, association and replacement. | A deck derived from a PRD leaves both current. Explicitly superseding that PRD retains its predecessor and flags the deck. Similar titles alone never merge records. |
| P5 | Surface possible drift at the point of use. | Changing a tracked file prompts a check. Acknowledging the parent cannot silently clear a dependent deck. Missing files and unverified links stay distinguishable. Metadata changes are hints, not content judgments. |
| P6 | Make evidence usable without a task. | Project shows folders, references and conversation history. Search finds their metadata. The CLI context exposes current sources and review signals without copying transcripts or document bodies. |
| P7 | Let people remove clutter without losing original work. | Park a source. It leaves the current view and agent context but remains searchable. Restore it with its relationships and review status intact. |

The [dashboard example](evidence/project.png) shows two attached directories and a presentation flagged after a change to its source. [Verification notes](PROJECT-QA.md) identify which workflows used live Rex processes and which used fixtures.

## Local project memory

**Decision.** Keep the project as the durable unit. A folder identifies where files live, a Rex session groups running terminals, and a provider thread identifies a conversation. Each can change independently. Decisions, evidence and deliverables stay with the project across those changes. RWS builds the next brief when needed. There is no permanent summary per conversation, deadline for relevance or required task workflow.

| ID | Requirement | Acceptance check |
| --- | --- | --- |
| P8 | Identify potential duplicates before starting another deliverable. | Compare tracked local documents on Project refresh or `rws insights .`. Explain overlap. Skip direct links and recognizable deck–PRD pairs. Dismiss for these versions, mark the pair related or park one. Recheck stale suggestions before applying. Never merge, overwrite or remove originals. |
| P9 | Keep a direct route to evidence. | A deliverable can use multiple inputs from different folders. Label the part of the deliverable that relies on each additional input. Link an exact user or assistant turn as evidence of creation, review or context. A later reply preserves the link. A missing or ambiguous message cannot redirect it to a different turn. |
| P10 | Separate proposed and accepted decisions. | Recognize explicit statements in the note and tracked prose. Show the claim, source, line and scope. Accept, dismiss or resolve a conflict. Recheck the evidence before accepting. A manually entered decision can also replace an earlier one. Both remain in Memory. Only the accepted successor appears as current. |
| P11 | Recheck work when it is used. | A changed input flags the affected draft and its labeled section. Each draft has independent review state. A missing input blocks acknowledgement. Delivering a deck suspends input warnings until reuse. Reopening it compares against the last review. A changed citation warns the reader and prevents highlighting the wrong passage. |
| P12 | Carry context across folders and agents. | Preview the generated brief on demand. With opt-in and a matching SessionStart registration, return the same brief to the provider. Wrong session, workspace, block, thread, tool, subagent or disabled setting yields no brief. The hook never types into a pane. |

### Example operating sequence

1. Attach the analysis folder to a discovery project. Save rough questions in the note. Track interview notes, data definitions and a PRD in place. A link alone is fine for material to revisit. To retain a meeting as a citable record after editing the working note, track the original file.
2. A meeting records “Decision: Limit pilot enrollment to 50 teams.” Accept it for Canada. A later meeting changes 50 to 25. Resolve the possible conflict once. If the change applies to a different cohort, edit the scope and keep both. Sequence helps locate the evidence. Only an explicit replacement retires the earlier decision.
3. Link the leadership deck to the PRD and the data definition. Label the extra input “Slide 3”. Mark the presented version delivered. If the definition changes, the working deck shows what to check. Reopen the presented version to see changes before reuse. Delivery is a status flag. A snapshot in Outputs preserves actual bytes independently of external edits.
4. Use `rws brief . "leadership deck"` or `rws brief . "research agenda"` in the next conversation. The relevant sources move up while the same accepted scope applies. Use `rws source . list` for paths, links and message references. Use `rws conversations . TOOL THREAD_ID` for recent turns. The work can continue as research, design or validation, with an optional implementation handoff.

### What is automatic and what needs a choice

- Opening or refreshing Project checks registered files and suggests matches and decisions. Tracking a folder alone does not crawl its contents. HTTP(S) links remain unverified. Slack and Granola retrieval is excluded. There is no background sync. The assistant or user must supply the local evidence or link.
- Freshness compares normalized text for supported files, ignoring whitespace and some Markdown decoration. Other files use metadata. Older records acquire a content baseline on review. Input checks cover direct relationships. A section label specifies where to look in the output. Changes elsewhere in the input can still trigger review.
- Analysis reads up to 60 active, non-delivered UTF-8 files of at most 128 KiB each, with extensions `.md`, `.markdown`, `.mdx`, `.txt`, `.rst` or `.adoc`. Skipped inputs show a reason. PDFs, binary slides and spreadsheets can be linked and monitored by metadata. Their contents are outside the matcher. Conversation links store a provider, thread, record fingerprint and metadata. The local reader is limited to the last 100 turns within 4 MiB. Links grant no live agent access.
- The [matcher](../core/similarity.mjs) samples the first 32,768 characters, compares wording and shared concepts, and can also use Apple's local English sentence embeddings via Swift on macOS. Set `RWS_EMBEDDINGS=off` to use the portable text comparison alone. Up to ten pairs appear at once. These are suggestions, with no guarantee of finding every equivalent document.
- [Decision recognition](../core/decisions.mjs) looks for explicit English wording such as “We agreed to…” and bullets under “Decisions”. It skips common tentative wording and code blocks. It shows up to 30 proposals at once. Opposing terms, negation and changed numbers can flag a conflict. Other disagreements can be missed. Approval is explicit. Dismissal applies to the normalized claim and scope. Changing a citation calls for review and never withdraws a decision automatically.
- The [brief](../core/brief.mjs) is limited to 6,000 UTF-8 bytes. It includes a working-note excerpt, current decisions and selected reference metadata. It omits source bodies, stored URL fields, transcript text, delivered copies and parked references. Text supplied in a note, title or decision can itself contain sensitive information. The optional [hook](../integrations/session-start.mjs) uses [Codex SessionStart](https://learn.chatgpt.com/docs/hooks#sessionstart) and [Claude Code SessionStart](https://code.claude.com/docs/en/hooks#sessionstart) additional context. Use `node integrations/setup.mjs` for installation details. Preview in Project and use `rws auto-context . on` or `off` for future managed sessions. The preference covers both providers for this workspace. A running chat is never rewritten.

### Evaluation

The [cross-folder scenario](../test/insights.test.mjs) checks two competing meeting statements, a working and delivered deck, a changed metric, an inaccessible folder and two different brief requests. The [dashboard scenario](../test/browser.py) checks citations, exact messages after late replies, and human resolution of matches and conflicts. The [private Rex scenario](../test/project-rex.py) checks real registration with simulated provider events. These tests establish which references RWS supplies. Whether a particular agent follows them and produces a good agenda or presentation requires a separate live evaluation.

## Practices behind the requirements

- [GitLab’s shared slide workflow](https://handbook.gitlab.com/handbook/marketing/product-and-technical-marketing/product-and-solution-marketing/getting-started/103/) and [Google’s linked objects](https://support.google.com/docs/answer/7009814?hl=en) illustrate intentional reuse with a separate update action.
- [Linear’s related issue suggestions](https://linear.app/docs/triage-intelligence) illustrate why a suggested duplicate needs an explanation and a way to decline it.
- [Tripadvisor’s reporting case study](https://www.rollstack.com/customers/tripadvisor) describes measured time savings for repeatable dashboard-to-slide mappings. That vendor report does not establish that automated decisions across arbitrary documents are reliable.
