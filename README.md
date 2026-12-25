# skybleed

Blood-native verified desktop reflex runner on top of [argos](https://github.com/ribelo/argos) powered by Liquid AI decision models (`d1.3` / `d1.3-ultra`, with local `d1-2B` sidecar support next).

Stack: **[bwl](https://github.com/ribelo/bwl)** (pure-Blood Wayland protocol/compositor) -> **[argos](https://github.com/ribelo/argos)** (headless virtual Wayland WM per agent) -> **skybleed** (verified visual reflex executor for MCP agents & CLI).

Release binary: **3.2 MB** static-except-`libc.so.6` (pure-Blood HTTPS/TLS 1.3, PNG encoder, JSON-RPC, MCP stdio, `SCM_RIGHTS` memfd frame reader, zero `unsafe` in `skybleed`, zero internal LLM planner).

## Why

- **Pure reflex runner, zero internal LLM planner:** your calling coding/computer-use agent (Codex, Claude Code, OpenCode, Mr. Robot) plans; `skybleed` executes grounded visual steps, multi-widget bursts (`act-batch`), and cached plan replays (`replay`) over MCP stdio or CLI, stopping cleanly with structured handback state whenever a gate fires.
- **Headless, parallel Linux desktops:** talks directly to `argos`'s `agent.sock` + `SCM_RIGHTS` memfd (no `admin.sock`, no `uinput`/X11 mouse hijack, no PipeWire/portal popups, no AT-SPI2/D-Bus scrapers).
- **Calibrated typed decisions, never regex over prose:** one state-billed Liquid `d1` call per settled frame answers `box` grounding (single or multi-widget batch), `noul` modal/loading/postcondition/`field_matches` pixel checks, and `choice` human handoff triggers (`login | captcha | twofa | payment | permission`).
- **Deterministic guards:**
  - Atomic `expect_seq` freshness on `argos` input + region-scoped `damage_rects` and exact pixel-diff verification (absorbs off-target blinking carets and no-op Chromium `wl_shm` full-viewport repaints while keeping any target-overlapping or >2% change strictly `Stale`).
  - Atomic `input_batch` for multi-widget form bursts (`act-batch`) and focus+type (`Action.Type`).
  - Zero damage within the quiet window is deterministically `NoEffect` (skips post-action model call).
  - Masked 8x8 BLAKE3 tile hashing + `wait_idle` `ignore_rects` so blinking cursors and clocks do not break idle or loop detection.
  - 16-entry loop ring over `(pre_tile_hash, step_id, quantised_box, post_tile_hash)` and hard step/decider/wall-clock budgets.
  - `Commit` risk tier forces `d1.3-ultra` (confidence >= 0.85) or triggers `argos handoff_request`, never auto-retried.
  - `verify_done` requires a fresh settled frame, `d1.3-ultra` agreement, and verifiable evidence (`--evidence-box`, `--evidence`, or `--non-visual-ok`).
  - Every step appends a structured JSONL trace record for offline calibration and `compile-plan` -> `replay`.

## Phase 0 Empirical Baseline

Measured on **210 real 1280x800 `argos` Wayland frames** (`google-chrome-stable`, `electron`, native `gtk4`, `qt6 kcalc`, `foot`) + 100 before/after postcondition pairs (see [docs/phase0-eval.md](docs/phase0-eval.md)):

- **Concrete `box` hit rate:** **99.5% (209/210)** on both `d1.3` and `d1.3-ultra` (2.0 px median center error; 0/25 absent-target false positives).
- **Goal-relative `box` hit rate:** `d1.3` 93.8%, `d1.3-ultra` **96.7%** (100% at `confidence >= 0.85`).
- **HTTPS keep-alive latency (Warsaw):** `d1.3-ultra` PNG 8 questions = **400 ms p50 / 425 ms p95** ($0.000088/call); PNG is 23% smaller and faster than JPEG on flat GUI frames.
- **`noul` postcondition false-positive rate (50 unchanged pairs incl. clocks & blinking carets):** **0.0% FPR** on 2-image before+after.

## Build & Verify

Requires Nix with flakes (pins Blood `0.0.23`) or a local Blood `0.0.23`+ toolchain:

```sh
nix develop --accept-flake-config -c blood check
nix develop --accept-flake-config -c blood test
nix develop --accept-flake-config -c blood lint
nix develop --accept-flake-config -c blood build --opt 3 skybleed.main -o skybleed
```

## Quickstart (CLI & MCP)

Start an `argos` session, spawn an app, and run verified steps, batches, or cached replays:

```sh
export LIQUID_API_KEY="liquid_..."

# Execute one verified micro-step against a live argos window
skybleed act \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --win 1 \
  --referent "The blue 'Publish Release' button at the bottom right." \
  --action click \
  --expect "Did the green confirmation banner appear?" \
  --risk commit \
  --trace traces.jsonl

# Ground up to 8 form widgets in ONE d1.3 call and inject atomically via argos input_batch
skybleed act-batch \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --win 1 \
  --steps-json steps.json \
  --expect "Are all form fields filled and the checkbox checked?" \
  --risk safe

# Compile verified JSONL traces into a replayable plan and replay with zero planner calls
skybleed compile-plan \
  --name release-flow \
  --traces traces.jsonl \
  --out release-plan.json \
  --done-claim "The green 'Release Published Successfully' banner is visible." \
  --done-evidence-box "The green 'Release Published Successfully' card."

skybleed replay \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --win 1 \
  --plan release-plan.json

# Verify task completion (d1.3-ultra + visual evidence_box)
skybleed done \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --win 1 \
  --claim "The release was published successfully." \
  --evidence-box "The green 'Release Published Successfully' card."

# Run as an MCP server over stdio (exposes act, act_batch, verify_done, replay_plan)
skybleed mcp --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --trace traces.jsonl
```

## Architecture

- `Decider` (`decider_types.blood`, `decider.blood`): Liquid `d1` typed decision interface (swappable for local `d1-2B` sidecar or cascade with zero executor changes).
- `ArgosTransport` (`argos_types.blood`, `argos_client.blood`): direct `agent.sock` + `SCM_RIGHTS` memfd wire transport (moving behind capability-explicit `service Desktop` in M0 so `Desktop.Argos` and `Desktop.Niri` share the same executor).
