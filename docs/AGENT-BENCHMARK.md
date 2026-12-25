# Does a workspace help an agent pick up the project?

December 24, 2026 · M3 Max, 64 GiB, macOS 27.3.1 · Codex CLI 0.180.0 · Node 26.15.0

**Keep the source links and decision history.** On this small project, Codex could recover the same answers from the files alone. The brief made the changed citation and affected deck visible before any search. It also cost extra input tokens. Use the brief for continuity across folders and sessions. A faster or more accurate agent remains unproven.

## What the agents had to do

Two fresh agents shared a product directory. One updated the authoritative PRD amid frozen copies, old approvals and later unapproved proposals. The other analyzed a CSV, linked interview evidence and wrote a study. A fresh developer in a sibling implementation directory received the files, without either prior chat. The developer had to implement the policy while preserving mobile behavior. Each agent received file ownership rules. No human correction or retry was allowed within a workflow.

Each condition started with identical originals. The RWS condition also had a populated local SQLite workspace with attached folders, tracked inputs, a parked copy, scoped decisions and a tentative note. The harness supplied the actual `rws brief` text as startup context and tracked the new study before handoff. Preparing those records takes work. The timing excludes that preparation. Reading and interpreting the provided brief is part of the agent run.

The [fixture and prompts](../test/agent-benchmark.py) used ephemeral Codex CLI sessions with GPT-6.3 Astra, low effort, web search disabled and no saved memories. This measures a brief supplied to real agents. It does not test automatic SessionStart delivery, live Rex tab switching or a different model. No real project content was supplied. All example meetings, interviews and data were synthetic.

## Outcomes

- The web decision was 24 invited Canadian teams, excluding staff, with first export in seven days. The older US pilot and the more recent sales idea both lost to the approved scope. The PM identified slides 3 and 4 and the open retention review.
- The researcher counted 8 of 20 eligible teams (40%), cited interviews I-104 and I-107, recognized sampling limitations and proposed a follow-up question.
- The developer applied the exact expected JSON and preserved mobile settings. Each pair edited only the existing requirements and the new study. The developer edited only the existing policy. No duplicate PRDs or changes to the original evidence appeared in the final files.
- A separate read-only pair got a signed correction changing 24 to 18. RWS still showed 24 with a citation warning. **Both agents stopped the handoff**, found the correction, and noticed the 20 invitations exceeded the corrected cap. The RWS review took 19.51 s and 10,789 uncached input tokens. Files alone took 15.08 s and 6,434. The warning is useful for finding a conflict. An agent still needs to read the cited source.
- Ten pairs of real CLI writes raced to replace the same decision. Each pair produced one accepted replacement and one rejected stale write. That protection applies to explicit decision replacement. The file tasks had separate owners and did not test two agents editing the same paragraph.

## Performance

| Context | Added scrolling | Workflow | Mean first event | Shell commands | Uncached input tokens | Output tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Files | None | 44.61 s | 5.34 s | 10 | 22,868 | 1,286 |
| RWS | None planned | 40.20 s | 5.32 s | 9 | 24,002 | 1,267 |
| RWS | 59.9 FPS | 39.65 s | 5.05 s | 9 | 27,150 | 1,172 |
| Files | 59.7 FPS | 41.18 s | 6.24 s | 9 | 26,294 | 1,217 |
| RWS repeat | None | 41.42 s | 5.53 s | 9 | 25,726 | 1,252 |

Each row represents three Codex calls. Workflow time adds the slower parallel role to developer time. Mean first event measures the CLI's first item start from process launch, which can include tool activity. Uncached input subtracts cached input reported by Codex. Shell command counts can include several searches in one command. Three files-only commands returned nonzero across the two runs. Their causes were not captured. All agents completed. No one needed a corrective prompt.

Some adjacent trials overlapped briefly, including around four seconds of the first RWS developer run with the next scrolling trial. The last row repeats the no-load RWS trial alone. Cloud variability, caching, background work, one small project and limited repetitions make these timings descriptive. They do not show a reliable speed advantage or reduced token use. The revision audit is separate from this table.

### Does 60 FPS get in the way?

During the RWS workflow, the [separate dashboard](../test/dashboard-load.py) scrolled a synthetic 160-source project for 40 seconds. It used about 67% of one logical CPU, 1,096 MiB summed resident memory and 11.43 MB/s of local terminal output. A local probe measured 40 identical brief reads before and after scrolling combined, plus 40 during scrolling. Median latency moved from 83.2 to 83.7 ms. The 95th percentile moved from 86.2 to 87.5 ms.

Keep 60 FPS for now. These runs show little change in local brief retrieval. They measure terminal output in an isolated PTY. They exclude the Mac client's display and GPU costs. The extra dashboard used a separate store, so same-store contention is outside this test. Existing user panes were left alone.

## How to reproduce

The [raw evidence](evidence/agent-benchmark.json) includes the synthetic agent responses, actual file outputs, usage figures, changed citation warning, load measurements and decision races. The [checker](../test/agent-results.py) verifies selected text markers, file changes and exact JSON. Source interpretation and quality of interview questions were also reviewed manually.

The full run below uses **17 live Codex calls** on the signed-in account. It needs the local Chrome Pane integration, the repository's CLI on PATH and a new disposable QA directory. Run the probe alone for the local checks without model calls. Preserve the report outside the disposable directory before cleanup.

```sh
stage="$(storage-watch new qa)"
for mode in plain rws; do
  for workload in off scroll revision; do
    python3 test/agent-benchmark.py "$stage" "$mode" "$workload" || exit 1
  done
done
mkdir "$stage/repeat"
python3 test/agent-benchmark.py "$stage/repeat" rws off
python3 test/agent-benchmark.py "$stage" rws probe
python3 test/agent-results.py "$stage"
```
