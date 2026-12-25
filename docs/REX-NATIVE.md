# A project pane inside Rex

**Recommendation** — Use a first-class Rex block for quick project work when a compatible server is available. Keep the graphical dashboard for long documents, visual reviews and editing. On the current server, the existing `rws panel` already runs in a terminal. Its current sections are tasks, agents, note and reviews.

## What works on this Mac

The Mac client 1.0.2-preview.2 build 2512 includes server 1.1.0-preview.2 (API 64). The running server moved from 1.0.1 (API 31) to that bundled version on December 24. Check `rex --autostart=false server status` for the running version. The older server did not advertise a custom block plugin API. The project block remains a separate prototype. Neither the checked client actions nor [Rex's documented custom UI](https://www.superlogical.com/rex/docs/customize/custom-ui) exposed a way to insert our own SwiftUI sidebar view.

The [Rex server release notes](https://www.superlogical.com/rex/changelog?platform=server) describe experimental Lua block support in 1.1.0-preview.2. A block occupies a normal pane with its own identity and methods. Rex renders its terminal UI. A user can put it in a split beside an agent or give it a tab. It does not need a browser, screenshots or a window positioned over Rex. It cannot replace the Mac app's sidebar.

I tested a [read-only Lua prototype](../rex/project-preview.lua) with a [private Rex server and synthetic RWS project](../test/project-block.py). The test creates a block, gives it dimensions and pushes selected fields from `rws project` through a typed refresh method. Its captured screen after replacing a decision and editing a tracked file reads as follows.

```text
Onboarding  /  Project

Current decisions
  Pilot for 25 teams

Sources to check
  Eligibility PRD

Conversations
  None
```

The same pane updated in place, rejected a mismatched project and retained the display on resize. The plugin process alone had about 32 MiB resident at capture. This figure excludes the server, client and short-lived RWS command. The test drives refresh explicitly. Production would need a controller to route verified project changes, handle reconnects and provide navigation back to the original evidence. The plugin should cache only the display projection and leave RWS responsible for the data. The project ID check prevents accidental mismatches. It does not authenticate a sender.

## Dashboard performance

The [benchmark](../test/dashboard-load.py) used the real dashboard, an isolated headless browser and a synthetic project with 160 source links on an M3 Max with 16 logical CPUs and 64 GiB RAM. It simulated a 120 × 40 terminal at 2× scale (2400 × 1600 physical pixels). After warmup it sent 60 wheel events per second for six seconds with a direction change every second. Each row represents one run.

| FPS setting | Fallback budget | Output FPS | 95th percentile frame gap | CPU while scrolling | End RSS | Terminal traffic |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | 3 MB/s | 15.3 | 76.5 ms | 61.5% | 1260 MiB | 2.98 MB/s |
| 30 | 3 MB/s | 15.3 | 76.0 ms | 61.0% | 1259 MiB | 2.98 MB/s |
| 45 | 3 MB/s | 15.2 | 75.1 ms | 61.0% | 1261 MiB | 2.94 MB/s |
| 60 | 3 MB/s | 15.3 | 76.8 ms | 61.0% | 1257 MiB | 2.98 MB/s |
| 30 | 8 MB/s | 30.2 | 34.6 ms | 62.7% | 1267 MiB | 5.86 MB/s |
| 45 | 8 MB/s | 39.2 | 29.5 ms | 61.8% | 1260 MiB | 7.59 MB/s |
| 60 | 8 MB/s | 39.2 | 29.8 ms | 63.9% | 1267 MiB | 7.59 MB/s |
| 45 | 14 MB/s | 44.7 | 23.8 ms | 63.5% | 1263 MiB | 8.68 MB/s |
| 60 | 14 MB/s | 59.7 | 18.0 ms | 63.0% | 1260 MiB | 11.59 MB/s |

The table simulates a terminal without display acknowledgements. Chrome Pane then paces output by bytes. With immediate simulated acknowledgements it delivered about 20, 30, 45 and 60 FPS respectively. The [14 measurements](evidence/dashboard-load.jsonl) include both paths. The active Mac client's reply behavior and actual screen frame rate remain unmeasured.

FPS counts complete viewer draw batches at the pseudo-terminal. CPU measures the dashboard and its browser and viewer descendants, with 100% equal to one logical core. RSS sums resident memory across those processes and can count shared pages more than once. Results exclude Rex, WindowServer and GPU cost. Traffic is local terminal output. The short idle samples include browser startup work. These tests cannot establish the cause of a sidebar transition delay.

New inline dashboards target 60 FPS with a 14 MB/s fallback budget. To try the lower-traffic setting for one launch, run this in a fresh local Rex terminal.

```sh
RWS_DASHBOARD_FPS=30 RWS_DASHBOARD_MBPS=8 rws dashboard --rexweb
```

### Reproduce on macOS

The preview test needs the 1.1.0-preview.2 Rex CLI. The benchmark needs the local [Chrome Pane installation](REX.md#browser-panes-on-mac). Neither command modifies the running Rex configuration.

```sh
python3 test/project-block.py
python3 test/dashboard-load.py --retina --ack 60 45 30 20
python3 test/dashboard-load.py --retina 20 30 45 60
python3 test/dashboard-load.py --retina --rate 8 30 45 60
python3 test/dashboard-load.py --retina --rate 14 60 45 30
```
