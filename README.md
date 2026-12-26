# skybleed

Blood-native god-mode MCP & CLI desktop reflex runner powered by Liquid AI decision models (`d1.3` -> `d1.3-ultra` default, with an optional local `LiquidAI/d1-2B` CUDA loopback sidecar) and an embedded pure-Blood [PsychoScript](https://github.com/anomalyco/psychoscript) TypeScript VM.

Stack: **[bwl](https://github.com/ribelo/bwl)** (pure-Blood Wayland protocol/compositor) -> **[argos](https://github.com/ribelo/argos)** (headless virtual Wayland WM per agent) or **niri** (physical Wayland desktop via `bwl` bindings) -> **skybleed** (fast visual reflex executor + in-process TypeScript automation over `service Desktop` + `service Decider`).

Release binary: **8.2 MB** static-except-glibc (`libc.so.6` + `libm.so.6`, pure-Blood HTTPS/TLS 1.3, Wayland screencopy + virtual pointer/keyboard client, PNG encoder, JSON-RPC, MCP stdio, `SCM_RIGHTS` memfd frame reader, in-process PsychoScript VM, zero `unsafe` in `skybleed`, zero internal LLM planner, zero Python/GPU dependencies inside the binary).

## Why

- **Pure reflex runner + embedded TypeScript, zero internal LLM planner:** your calling agent (Codex, Claude Code, OpenCode, Mr. Robot) or your terminal is the planner. `skybleed` executes grounded visual step bursts (`run`), continuous paced `Path` strokes, in-process TypeScript scripts (`eval` / `desktop_eval`, or pinned `script` steps inside `desktop_run`), and short pure-`d1` goal sprints (`do`) over `service Desktop`.
- **Zero-`d1` direct execution out of the box:** `Decider` initializes lazily. Scripts that only call `desktop.*` (and direct coordinate/key/path commands) run with **zero `LIQUID_API_KEY`**, zero local sidecar, and zero model calls (~0.25 ms warm script startup in MCP, ~1 µs cached host call).
- **Two first-class pure-Blood `service Desktop` backends** (zero `grim`, zero `wtype`, zero `uinput`, zero `libwayland`, zero backend identifiers in `reflex*.blood` / `script*.blood`):
  - **`DesktopArgos` (`--backend argos`):** direct `agent.sock` + `SCM_RIGHTS` memfd, atomic `expect_seq` + `input_batch`, `damage_rects` + exact pixel-diff rebase for Chromium `wl_shm`.
  - **`DesktopNiri` (`--backend niri`):** direct `$NIRI_SOCKET` JSON IPC + pure-Blood Wayland client over `bwl` (`zwlr_screencopy_manager_v1`, `zwlr_virtual_pointer_manager_v1` v2 per-output `motion_absolute` with HiDPI scaling, `zwp_virtual_keyboard_manager_v1` with `bwl.MINIMAL_XKB_KEYMAP`).
  - **`DesktopReplay`:** deterministic fault-injecting test layer + cap-keyed conformance suite (`skybleed conformance`).
- **Speed & accuracy primitives:**
  - Continuous `Path` input event: 1 `Down`, N paced `Move`s (16 ms default calibrated against Chrome 60 Hz pointermove coalescing: 62/64 points delivered vs 1/64 at 0 ms), 1 `Up`.
  - Embedded PsychoScript VM (`desktop.*` + `d1.*` in frame pixels, lazy frame cache reused across consecutive `d1.*`/`desktop.pixel()` calls, `ps.Limits` instruction cap halting infinite loops, `ScriptStarted`/`ScriptEnded` JSONL journal records).
  - Consecutive steps without intermediate `expect` / `repeat` / `at` / `drag` / `path` / `script` ground ALL their referents in **one** multi-`box` decision call and inject atomically.
  - Zero-damage settle is deterministically `NoEffect`; 16-entry masked 8x8 BLAKE3 tile-hash loop ring prevents clicking dead pixels forever.

## Empirical Benchmark (`docs/phase0-eval.md`)

Measured on **210 real 1280x800 `argos` Wayland frames** (`google-chrome-stable`, `electron`, native `gtk4`, `qt6 kcalc`, `foot`) + **300 absent-target negatives** + **100 before/after `noul` pairs**:

| Model | Concrete `box` hit | Median err | Goal-relative `box` hit | 2-img `noul` FPR | Warm latency (p50) |
|---|---:|---:|---:|---:|---:|
| **`d1.3-ultra`** (hosted, escalation default) | **99.5%** (209/210) | 2.0 px | **96.7%** (100% @ conf >= 0.85) | **0.0%** (0/50) | 400 ms (Warsaw, 8q PNG) |
| **`d1.3`** (hosted, default) | **99.5%** (209/210) | 2.0 px | 93.8% | **0.0%** (0/50) | 421 ms (Warsaw, 8q PNG) |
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

## Quickstart (Terminal CLI & MCP)

Default decider routing is hosted `d1.3-ultra` for `skybleed do` and hosted `d1.3` -> escalate to `d1.3-ultra` for `run`/`look`/`eval` (`LIQUID_API_KEY`). Add `--local` to route Tier 0 through an optional local `LiquidAI/d1-2B` loopback sidecar (`sidecar/sidecar.py`). `desktop.*`-only scripts and direct inputs need no key at all.

```sh
# Print TypeScript declarations for embedded scripts
skybleed types > skybleed.d.ts

# Mode A1: run an in-process TypeScript script (works with NO LIQUID_API_KEY if only using desktop.*)
skybleed eval --backend niri --code '
  const pts: Pt[] = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    pts.push({ x: 640 + Math.cos(a) * 140, y: 400 + Math.sin(a) * 140 });
  }
  desktop.path(pts);
  return pts.length;
'

# Mode A2: mix visual d1 steps and pinned TypeScript scripts in one burst
export LIQUID_API_KEY="liquid_..."
skybleed run --backend niri \
  "click Freedraw tool icon" \
  "script draw_circle.ts" \
  "click Selection tool icon"

# Plain-text steps directly on your live niri desktop (or --backend argos --socket PATH)
skybleed run --backend niri \
  "click 'One way'" \
  "click 'Where to?'" \
  "type Zurich" \
  "click 'Zurich Airport ZRH'" \
  "click blue 'Search' button | expect Did flight results appear?"

# Short pure-d1 goal-directed sprint (zero outer LLM)
skybleed do --backend niri --max-steps 8 \
  "find cheapest one-way flight from Warsaw to Zurich"

# List desktop capabilities & targets, inspect a frame, or verify backend conformance
skybleed targets --backend niri
skybleed look --backend niri --image
skybleed conformance --backend niri

# Run as a pure 5-tool MCP server over stdio:
#   desktop_targets, desktop_look, desktop_run, desktop_eval, desktop_handoff
skybleed mcp --backend argos --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --journal run.jsonl
skybleed mcp --backend niri --journal run.jsonl
```

## Architecture

Strictly two narrow Blood `service` boundaries + embedded pure-Blood PsychoScript (`vendor/psychoscript`, `caps: []`, zero FFI):
- `Desktop` (`desktop_types.blood`): `DesktopArgos` (`desktop_argos.blood` over `ArgosTransport`), `DesktopNiri` (`desktop_niri.blood` over `NiriTransport` + `bwl`), `DesktopReplay` (`desktop_replay.blood` fault-injecting test layer + `desktop_conformance.blood`), and future `DesktopBleed`.
- `Decider` (`decider_types.blood`, `decider.blood`): lazy `Decider.Tiered` routing `Small` (`d1.3`) / `Ultra` (`d1.3-ultra`) / optional `Local` (`d1-2B` loopback sidecar).
- `script.blood` (`script_types.blood`): in-process PsychoScript VM exposing `desktop.*` and `d1.*` over `Desktop` + `Decider`.
