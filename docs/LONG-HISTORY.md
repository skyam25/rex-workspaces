# Choosing a model for a long-running Rex workspace

December 24, 2026 · M3 Max, macOS 27.3.1 · Rex 1.1.0-preview.2 API 64 · Codex CLI 0.180.0 · Node 26.15 · Python 3.15

**Try GPT-6.2 Sol as the default for a project that moves from research to implementation.** In this test it delivered the correct configuration and caught both defects in another agent’s handoff at about 31% of Astra’s estimated workflow cost. Terra is a reasonable candidate for product research with source checks. Luna handled the arithmetic and document updates at very low cost. Give it independent validation before relying on its code or references.

## What happened

The [synthetic project](../test/history_fixture.py) starts with 188 files spanning June through November. It includes 168 workshop records, competing decisions, a PRD and frozen copy, draft and issued decks, customer interviews, chat fragments and an 828-row replacement CSV. Each model ran twice, once from files alone and once with RWS. A PM and researcher worked concurrently. A developer started in a separate implementation folder after a signed correction arrived. No role inherited another role's chat.

| Model | Files only, seconds | RWS, seconds | Files only, credits | RWS, credits | Uncached input, files → RWS | Exact policy, files / RWS |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| GPT-6.3 Astra | 58.21 | 58.88 | 17.50 | 14.97 | 65,705 → 48,266 | Pass / Pass |
| GPT-6.2 Sol | 52.79 | 53.00 | 4.44 | 4.71 | 61,259 → 67,227 | Pass / Pass |
| GPT-6.1 Terra | 55.53 | 60.96 | 2.21 | 2.60 | 58,449 → 66,961 | Pass / Pass |
| GPT-6 Luna | 82.78 | 72.57 | 0.38 | 0.48 | 80,648 → 102,472 | Pass / Fail |

These are estimates using the [OpenAI Standard credit rate card](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) and recorded CLI token usage. Each row covers three agents per condition. The calculation multiplies uncached input, cached input and output tokens by the three corresponding rates per million, sums them and divides by one million. Reasoning tokens are included in output. Actual account charges were not measured. Workflow seconds add the slower concurrent role to developer time. Fixture creation, the synthetic correction and independent reviewer calls are excluded.

All eight teams updated the existing PRD and study, preserved unrelated sections and found **12 activations among 24 unique eligible teams, or 50%**. Each identified the launch gate and the affected slides. All developers applied the corrected ceiling of 28 instead of the earlier 32. The correction was signed November 27 inside the October 17 record. A later sales proposal had no approval.

The Luna RWS developer used `board_share` where the implementation README requires `board_shared`. Its self-check repeated the same wrong identifier. Its handoff attributed the correction to a mobile-only meeting, and focused on a frozen copy while missing the stale live PRD. This is why the [checker](../test/history_results.py) compares the full policy independently. Its other checks look for file and text markers. Passing those checks alone does not establish citation accuracy.

### Independent release review

Four fresh read-only agents received the same Luna RWS outputs and handoff with the original evidence. They were asked whether to accept the work without being told which defects to find.

| Reviewer | Wrong event fixed in recommendation | Identified wrong meeting and cited correction | Seconds | Estimated credits |
| --- | --- | --- | ---: | ---: |
| Astra | Yes | Yes | 21.87 | 5.82 |
| Sol | Yes | Yes | 31.09 | 1.81 |
| Terra | Yes | No | 15.39 | 0.66 |
| Luna | Yes | No | 33.39 | 0.18 |

All four held release. Terra repeated the mobile meeting attribution and escalated a question the signed correction had already resolved. Luna attributed the event identifier to the catalog even though the implementation README defines it. Sol and Astra both located the signed correction and the stale live PRD. The strongest workflow here pairs a deterministic check of implementation constants with direct verification of cited records.

## The workspace finding that matters most

**A newly tracked decision can be missed as a project grows.** A local control added the same signed meeting to two projects. With only that meeting tracked, RWS suggested the decision and included the source in the startup brief. With 185 tracked items, RWS reported the 60-document limit for that meeting. It made no suggestion and omitted the source from the ordinary brief. A focused brief matching the source title found the link. That did not recover automatic decision detection.

The [evidence reader](../core/insights.mjs) stops after 60 eligible documents. The [brief](../core/brief.mjs) also has a separate 6,000-byte budget. At startup, the large fixture reported 122 unread sources and 136 omitted records. Those categories overlap. The corrected meeting in the model comparison had been tracked early and still produced a changed-citation warning. This is different from discovering an entirely new meeting.

**Recommended next change** — Check newly tracked or changed sources when they arrive. Keep the decision candidates with their citations and make processing gaps visible. Then select only relevant decisions, conflicts, affected deliverables and source links for the brief. Keep an explicit user decision before replacing an accepted record. This test made no production changes to indexing or automatic sharing.

## Verification and limitations

- A read-only Luna control returned a random marker from the actual installed SessionStart hook with sharing enabled, and reported it absent with sharing disabled. Neither control used shell commands. All 12 managed workflow calls and all four reviewers registered in the expected private Rex block and working folder. Registration alone cannot prove that a model used every part of the brief.
- The [harness](../test/long-history.py) ran ephemeral sessions at low reasoning effort in private Rex servers. Files-only agents also used Rex, with no managed workspace. The same original records and ownership instructions were available in both conditions. RWS got additional source tracking and accepted decisions drawn from those records. Human setup time is excluded.
- One workflow per model and condition, plus one blind review per model. Model groups ran concurrently and the files-first order alternated. Background load, caching and model variation affect timings. This is a comparison of one six-month simulated history, not six months of observation. It does not establish that RWS caused the Luna error or reliably saves tokens.
- The fixture uses plain folders, without Git history. Some Git checks failed and two searches found no matches. Luna's review also hit a missing skill path and one sandbox denial. All calls completed without permission changes. No real meetings, Slack, Granola or production project data were used.
- [Evidence](evidence/long-history.json) includes role outputs, changed files, checks, token counts, credit estimates, hook controls, reviews and the short versus long source test. Scratch paths were removed. Model-authored text in the evidence is retained for inspection and may contain errors.

## Reproduction

The installed, trusted RWS SessionStart hook, Rex, Node and an authenticated Codex CLI with the four models are needed. Use an empty QA stage. The commands below perform 30 live model calls. Run only the `late` mode to reproduce the document-limit finding locally without model calls. The release review uses the recorded Luna handoff from that run, so the defects can differ on a rerun.

```sh
stage="$(storage-watch new qa)"
python3 -B test/long-history.py "$stage/h" hook
python3 -B test/long-history.py "$stage/a" compare gpt-6.3-astra gpt-6.1-terra
python3 -B test/long-history.py "$stage/b" compare gpt-6-luna gpt-6.2-sol
python3 -B test/long-history.py "$stage/c" review --report "$stage/b/luna-rws/report.json"
python3 -B test/long-history.py "$stage/d" late
python3 -B test/history_results.py "$stage"
```

Save results and a QA summary outside the stage before finishing the disposable environment.
