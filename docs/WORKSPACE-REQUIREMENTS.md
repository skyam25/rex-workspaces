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
| Know what changed | A terminal screen is a partial view. Rex has no knowledge of meeting decisions, document authority or provider history. | Use registered sources and authorized connectors. Missing, inaccessible or ambiguous information must remain visible as a gap. |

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

## Next requirements, outside the first release

1. **Capture once.** On request or an authorized refresh, retrieve relevant Slack replies, Granola notes and associated discussions. Keep stable external IDs, deep links, event and retrieval times, access scope and revision markers. Recheck older threads for late replies. Repeating a query must not double-count evidence. Report coverage gaps. Never change sharing settings to obtain context.
2. **Recognize related work.** Search across authorized folders and linked sources while working. Suggest existing work in the background. Allow multiple inputs, links to sections and links to provider turns. Record which sessions produced or reviewed an artifact. Similarity can propose a match, never silently collapse two documents.
3. **Resolve authority by subject.** A shared repository may own a metric, a PRD may own eligibility, and an approved exception may cover only one pilot. Preserve the precise claim, evidence, scope and replacement. A newer draft cannot overturn an accepted decision by date alone. If a conflict remains unresolved, expose it to the next agent.
4. **Keep maintenance proportional.** Recheck inputs on reuse or refresh. Ignore formatting-only changes after comparing relevant content. Identify which statement in a living deliverable might change. Leave a delivered deck intact and check its inputs before reuse. No recurring approval queue for routine deduplication.
5. **Resume with the right evidence.** Generate a small, on-demand view for the next conversation from applicable decisions, links, changes and uncertainty. Allow deeper retrieval. Avoid creating a summary per session. Integrations must distinguish what was actually retrieved from a suggestion to look something up.

## End-to-end evaluation

Use a synthetic project with two folders, a shared metric definition, an existing PRD, a presented deck, a draft deck and two competing meeting statements. Start a fresh agent after the original exits. Ask for a revised presentation and then a research agenda. Check whether it finds the original, distinguishes the audiences, cites the correct meeting, preserves the presented copy, and carries the resolved scope across both requests. Repeat with one source inaccessible and an old thread receiving a late reply. Record duplicate deliverables, missed changes, false alerts, unnecessary confirmations and manual filing steps. P1–P7 establish the local foundation. Full evaluation requires the later retrieval and reasoning work.

## Practices behind the requirements

- [GitLab’s shared slide workflow](https://handbook.gitlab.com/handbook/marketing/product-and-technical-marketing/product-and-solution-marketing/getting-started/103/) and [Google’s linked objects](https://support.google.com/docs/answer/7009814?hl=en) illustrate intentional reuse with a separate update action.
- [Linear’s related issue suggestions](https://linear.app/docs/triage-intelligence) illustrate why a suggested duplicate needs an explanation and a way to decline it.
- [Tripadvisor’s reporting case study](https://www.rollstack.com/customers/tripadvisor) describes measured time savings for repeatable dashboard-to-slide mappings. That vendor report does not establish that automated decisions across arbitrary documents are reliable.
