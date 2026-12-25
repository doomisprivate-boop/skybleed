# skybleed

Blood-native god-mode MCP & CLI desktop reflex runner powered by Liquid AI decision models (`d1.3` / `d1.3-ultra`, with an optional local `LiquidAI/d1-2B` CUDA loopback sidecar).

Stack: **[bwl](https://github.com/ribelo/bwl)** (pure-Blood Wayland protocol/compositor) -> **[argos](https://github.com/ribelo/argos)** (headless virtual Wayland WM per agent) -> **skybleed** (fast visual reflex executor over `service Desktop` + `service Decider`).

Release binary: **3.5 MB** static-except-`libc.so.6` (pure-Blood HTTPS/TLS 1.3, PNG encoder, JSON-RPC, MCP stdio, `SCM_RIGHTS` memfd frame reader, zero `unsafe`, zero internal LLM planner, zero GPU/Python dependencies inside the binary).

## Why

- **Pure MCP reflex runner, zero internal LLM planner:** your calling agent (Codex, Claude Code, OpenCode, Mr. Robot) is the planner. `skybleed` executes grounded visual step bursts at full speed over `service Desktop` and stops cleanly with structured handback state (`status`, `completed_steps`, `stopped_at`, `input_committed`, `events_applied`, `last_token`, `last_frame`) only on simple anti-stupidity guards (`Done`, `TargetNotFound`, `LowConfidence`, `NoEffect`, `LoopDetected`, `StaleExhausted`, `BudgetExhausted`, `TargetLost`, `Locked`).
- **Capability-explicit `service Desktop`:** core reflex logic (`reflex.blood`) has zero backend identifiers and runs identically over `Desktop.Argos` (`agent.sock` + `SCM_RIGHTS` memfd), `Desktop.Replay` (deterministic fault-injecting test layer), and upcoming `Desktop.Niri` (`bwl` Wayland client bindings).
- **Speed & accuracy primitives:**
  - Consecutive steps without intermediate `expect` / `repeat` / `at` ground ALL their referents in **one** multi-`box` decision call and inject atomically via `input_batch`.
  - `InputGuard.Region` uses `argos` `expect_seq` + `damage_rects` + exact pixel-diff fallback over memfd so off-target blinking carets and Chromium `wl_shm` full-viewport no-op repaints rebase cleanly with zero wasted model calls, while target-overlapping changes stay strictly `Stale`.
  - Optional `expect` verification (skip for max speed: 1 decision call per step/burst), bounded `repeat: { until, max }`, and raw-pixel `at: { token, x, y }` escape hatch.
  - Zero-damage settle is deterministically `NoEffect`; 16-entry masked 8x8 BLAKE3 tile-hash loop ring prevents clicking dead pixels forever.
  - Append-only JSONL run journal (`--journal`) for offline calibration, replay, and inspection.

## Empirical Benchmark (`docs/phase0-eval.md`)

Measured on **210 real 1280x800 `argos` Wayland frames** (`google-chrome-stable`, `electron`, native `gtk4`, `qt6 kcalc`, `foot`) + **300 absent-target negatives** + **100 before/after `noul` pairs**:

| Model | Concrete `box` hit | Median err | Goal-relative `box` hit | 2-img `noul` FPR | Warm latency (p50) |
|---|---:|---:|---:|---:|---:|
| **`d1.3-ultra`** (hosted) | **99.5%** (209/210) | 2.0 px | **96.7%** (100% @ conf >= 0.85) | **0.0%** (0/50) | 400 ms (Warsaw, 8q PNG) |
| **`d1.3`** (hosted) | **99.5%** (209/210) | 2.0 px | 93.8% | **0.0%** (0/50) | 421 ms (Warsaw, 8q PNG) |
| **`d1-2B`** (optional local RTX 5070 Ti sidecar) | **99.5%** (209/210) | **0.9 px** | 74.3% (100% @ conf >= 0.50) | **0.0%** (0/50) | **92 ms** (1q) / **114 ms** (4q) |

Cascade gate (`d1-2B` local when `found >= 0.90 && confidence >= 0.80`, else escalate to `d1.3-ultra`): keeps **89.5%** of concrete calls local (~100 ms, $0) with **0 wrong boxes** and **0/300 absent false positives**, matching `d1.3-ultra` end-to-end accuracy (**99.5% concrete / 96.7% goal-relative**).

## Build & Verify

Requires Nix with flakes (pins Blood `0.0.23`) or a local Blood `0.0.23`+ toolchain:

```sh
nix develop --accept-flake-config -c blood check
nix develop --accept-flake-config -c blood test
nix develop --accept-flake-config -c blood lint
nix develop --accept-flake-config -c blood build --opt 3 skybleed.main -o skybleed
```

## Quickstart (CLI & MCP)

```sh
export LIQUID_API_KEY="liquid_..."

# List desktop capabilities and live targets
skybleed targets --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock"

# Capture a target frame and optionally answer typed d1 questions
skybleed look --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --target win:1 --image

# Run a multi-step visual burst (optional --journal, optional --local-endpoint for d1-2B)
skybleed run \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --target win:1 \
  --steps-json steps.json \
  --model small \
  --escalate ultra \
  --journal run.jsonl

# Verify live desktop conformance against DesktopCaps
skybleed conformance --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --target win:1

# Run as a pure 4-tool MCP server over stdio:
#   desktop_targets, desktop_look, desktop_run, desktop_handoff
skybleed mcp --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --journal run.jsonl
```

Optional local Tier 0 `LiquidAI/d1-2B` CUDA loopback sidecar (`sidecar/sidecar.py`, ~3.8 GiB VRAM, zero Python/GPU deps in the Blood binary):

```sh
# Start local loopback sidecar on 127.0.0.1:8712, then pass --local-endpoint & --model local
skybleed mcp \
  --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" \
  --local-endpoint http://127.0.0.1:8712/decisions/v1/systemone \
  --model local \
  --escalate ultra
```

## Architecture

Strictly two narrow Blood `service` boundaries:
- `Desktop` (`desktop_types.blood`): `DesktopArgos` (`desktop_argos.blood` over `ArgosTransport`), `DesktopReplay` (`desktop_replay.blood` fault-injecting test layer + `desktop_conformance.blood`), and future `DesktopNiri` / `DesktopBleed`.
- `Decider` (`decider_types.blood`, `decider.blood`): `Decider.Tiered` routing `Local` (`d1-2B` loopback sidecar) / `Small` (`d1.3`) / `Ultra` (`d1.3-ultra`).
