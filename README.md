# skybleed

[![CI](https://github.com/ribelo/skybleed/actions/workflows/ci.yml/badge.svg)](https://github.com/ribelo/skybleed/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Blood-native MCP & CLI desktop reflex runner powered by Liquid AI decision models (`d1.3-ultra` default for `do`, `d1.3` -> `d1.3-ultra` escalation for `run`/`eval`/`mcp`, `d1.3` default for `look` with `--model ultra`/`--local` override, plus optional local `LiquidAI/d1-2B` CUDA loopback sidecar) and an embedded pure-Blood [PsychoScript](https://github.com/anomalyco/psychoscript) TypeScript VM.

Part of the pure-Blood Wayland desktop stack: [**`bwl`**](https://github.com/ribelo/bwl) (pure-Blood Wayland protocol/compositor) -> [**`argos`**](https://github.com/ribelo/argos) (headless virtual Wayland WM per agent) or **`niri`** (physical Wayland desktop via `bwl` bindings) -> **`skybleed`** (fast visual reflex executor + in-process TypeScript automation) -> **`bleed`** (scrollable tiling Wayland compositor with isolated agent Worlds, driven through `--backend bleed`).

Status: **experimental**. Built and tested with Blood `0.0.23` on `x86_64` Linux (225 memory-scrubbed native tests, 0 `skybleed` lint findings). Release binary is **~8.0 MB**, linking only `libc.so.6` and `libm.so.6` (pure-Blood HTTPS/TLS 1.3, Wayland screencopy + virtual pointer/keyboard client, PNG encoder, JSON-RPC, MCP stdio, `SCM_RIGHTS` memfd frame reader, embedded PsychoScript VM, zero `unsafe` in `skybleed`, zero internal LLM planner, zero Python/GPU deps in the binary).

## Why

- **Pure reflex runner + embedded TypeScript, zero internal LLM planner:** your calling agent (Codex, Claude Code, OpenCode, Mr. Robot) or your terminal is the planner. `skybleed` executes grounded visual step bursts (`run`), deterministic async waits (`wait` / `repeat`), continuous paced `Path` strokes, in-process TypeScript scripts (`eval` / `desktop_eval`, or pinned `script` steps inside `desktop_run`), and autonomous pure-`d1` goal loops (`do`) over `service Desktop`.
- **Zero-`d1` direct execution out of the box:** `Decider` initializes lazily. Scripts that only call `desktop.*` (and direct coordinate/key/path commands) run with **no `LIQUID_API_KEY`**, no local sidecar, and zero model calls (~0.25 ms warm script startup in MCP, ~1 µs cached host call).
- **Three first-class pure-Blood `service Desktop` backends** (zero `grim`, zero `wtype`, zero `uinput`, zero `libwayland`, zero DOM/CDP scrapers, zero backend identifiers in `reflex*.blood` / `script*.blood`):
  - **`DesktopArgos` (`--backend argos`):** direct `agent.sock` + `SCM_RIGHTS` memfd, atomic `expect_seq` + `input_batch`, `damage_rects` + exact pixel-diff rebase for Chromium `wl_shm`.
  - **`DesktopNiri` (`--backend niri`):** direct `$NIRI_SOCKET` JSON IPC + pure-Blood Wayland client over `bwl` (`zwlr_screencopy_manager_v1`, `zwlr_virtual_pointer_manager_v1` v2 per-output `motion_absolute` with HiDPI scaling, `zwp_virtual_keyboard_manager_v1` with `bwl.MINIMAL_XKB_KEYMAP`, plus click-to-key and chord-to-key focus pacing for Electron/CEF/Chromium).
  - **`Desktop.Bleed` (`--backend bleed`):** JSON-RPC over the control socket of a `bleed` World (human or agent) + sealed `SCM_RIGHTS` memfd frames, atomic `input_batch` with region guard, margin and ignore masks, window-local points for windows that are unfocused or anywhere on the output, compositor-side pacing, scroll, and `handoff` that asks the human in the `bleed` HUD.
  - **`DesktopReplay`:** deterministic fault-injecting test layer + cap-keyed conformance suite (`skybleed conformance`).
- **Pure-`d1` autonomous goal loop (`skybleed do`):** decomposes plain-English goals into clauses via `Spans`, runs batched atomic `noul` state probes + typed `choice` actions + region crop-zoom on dense UIs + 2-image post-condition latching, supports `super+d` launcher chords, and tolerates blinking carets and animated side panels (up to 33% out-of-guard damage outside the target rect).
- **Speed & anti-stupidity guards:**
  - Continuous `Path` input event: 1 `Down`, N paced `Move`s (16 ms default calibrated against Chrome 60 Hz pointermove coalescing: 62/64 points delivered vs 1/64 at 0 ms), 1 `Up`.
  - Embedded PsychoScript VM (`desktop.*` + `d1.*` in frame pixels, lazy frame cache reused across consecutive `d1.*` / `desktop.pixel()` calls, `ps.Limits` instruction cap halting infinite loops, `ScriptStarted` / `ScriptEnded` JSONL journal records).
  - Consecutive steps without intermediate `expect` / `repeat` / `wait` / `at` / `drag` / `path` / `script` ground all referents (up to 8 aimed targets / 32 steps per burst) in **one** multi-`box` decision call and inject atomically.
  - Zero-damage settle is deterministically `NoEffect`; 16-entry masked 8x8 BLAKE3 tile-hash loop ring prevents clicking dead pixels forever.

## Empirical Benchmark (`docs/phase0-eval.md`)

Measured on **210 real 1280x800 `argos` Wayland frames** (`google-chrome-stable`, `electron`, native `gtk4`, `qt6 kcalc`, `foot`) + **300 absent-target negatives** + **100 before/after `noul` pairs**:

| Model | Concrete `box` hit | Median err | Goal-relative `box` hit | 2-img `noul` FPR | Warm latency (p50) |
|---|---:|---:|---:|---:|---:|
| **`d1.3-ultra`** (hosted, `do` default / escalation) | **99.5%** (209/210) | 2.0 px | **96.7%** (100% @ conf >= 0.85) | **0.0%** (0/50) | 400 ms (Warsaw, 8q PNG) |
| **`d1.3`** (hosted, `run`/`look`/`eval` default) | **99.5%** (209/210) | 2.0 px | 93.8% | **0.0%** (0/50) | 421 ms (Warsaw, 8q PNG) |
| **`d1-2B`** (optional local RTX 5070 Ti sidecar) | **99.5%** (209/210) | **0.9 px** | 74.3% (100% @ conf >= 0.50) | **0.0%** (0/50) | **92 ms** (1q) / **114 ms** (4q) |

Cascade gate (`d1-2B` local when `found >= 0.90 && confidence >= 0.80`, else escalate to `d1.3-ultra`): keeps **89.5%** of concrete calls local (~100 ms, $0) with **0 wrong boxes** and **0/300 absent false positives**, matching `d1.3-ultra` end-to-end accuracy (**99.5% concrete / 96.7% goal-relative**).

Live blind end-to-end runs verified on real 1080p60 sessions (zero DOM/CDP, zero hardcoded pixel coords):
- **Google Flights on live fullscreen `niri` (`skybleed do`):** Warsaw -> Tokyo Jan 15, 2027 to live prices in 21 `d1.3-ultra` calls ($0.0035, 32.9 s).
- **Grafana Play & TradingView (`skybleed do`):** folder navigation + time-range change (`15` calls, $0.0014) and cookie dismissal + 15m timeframe + Watchlist switch (`18` calls, $0.0015).
- **9x9 Minesweeper (`skybleed eval`):** grounded via `d1.ask()`, cell reading (`desktop.pixel()`) and constraint solver running 100% inside embedded pure-Blood PsychoScript — solved in 2 seconds (`3` calls, $0.00022).
- **2048 & Pokemon Showdown (`skybleed eval` + `d1.ask()`):** 168 continuous 2048 moves to `128` tile (score `1688`), 9-turn live Gen 9 Random Battle.
- **LibreOffice Calc & Excalidraw (`skybleed eval`):** live spreadsheet report formatting + bar chart (`6` decisions), 44/48-frame Color Scale pixel animations driven via cell formulas, and hand-inked `desktop.path` vector diagrams.

## Build & Verify

Requires Nix with flakes (pins Blood `0.0.23`) or a local Blood `0.0.23`+ toolchain:

```sh
nix develop --accept-flake-config -c blood pkg fetch
nix develop --accept-flake-config -c blood check
nix develop --accept-flake-config -c blood test
BLOOD_RT_SCRUB=1 BLOOD_RT_NOCACHE=1 nix develop --accept-flake-config -c blood test
nix develop --accept-flake-config -c blood lint
nix develop --accept-flake-config -c blood build --opt 3 skybleed.main -o skybleed
```

## Quickstart (Terminal CLI & MCP)

Default decider routing is hosted `d1.3-ultra` for `skybleed do`, hosted `d1.3` -> escalate to `d1.3-ultra` for `run`/`eval`/`mcp`, and single-call hosted `d1.3` for `look` (override with `--model ultra` or `--local`). Add `--local` to route Tier 0 through an optional local `LiquidAI/d1-2B` loopback sidecar (`sidecar/sidecar.py`). `desktop.*`-only scripts and direct inputs need no key at all.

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
  "click blue 'Search' button" \
  "wait 2500 | expect Did flight results appear?"

# Autonomous pure-d1 goal loop (single plain-English goal, zero outer LLM)
skybleed do --backend niri --max-steps 18 \
  "Find one-way flights from Warsaw to Tokyo on January 15, 2027. Stop when flight results with prices are visible."

# List desktop capabilities & targets, inspect a frame, or verify backend conformance
skybleed targets --backend niri
skybleed look --backend niri --image
skybleed conformance --backend niri

# Run as a 5-tool MCP server over stdio:
#   desktop_targets, desktop_look, desktop_run, desktop_eval, desktop_handoff
skybleed mcp --backend argos --socket "$XDG_RUNTIME_DIR/argos/demo/agent.sock" --journal run.jsonl
skybleed mcp --backend niri --journal run.jsonl
skybleed mcp --backend bleed --bleed-socket "$XDG_RUNTIME_DIR/bleed-agent-1.ctl" --journal run.jsonl
```

## Architecture

Strictly two narrow Blood `service` boundaries + embedded pure-Blood PsychoScript (`vendor/psychoscript`, `caps: []`, zero FFI):
- `Desktop` (`desktop_types.blood`): `DesktopArgos` (`desktop_argos.blood` over `ArgosTransport`), `DesktopNiri` (`desktop_niri.blood` over `NiriTransport` + `bwl`), `DesktopReplay` (`desktop_replay.blood` fault-injecting test layer + `desktop_conformance.blood`), and `Desktop.Bleed` (`desktop_bleed.blood` over `BleedTransport` in `bleed_client.blood`).
- `Decider` (`decider_types.blood`, `decider.blood`): lazy `Decider.Tiered` routing `Small` (`d1.3`) / `Ultra` (`d1.3-ultra`) / optional `Local` (`d1-2B` loopback sidecar) with `noul`, `choice` (`multiple`/`order`/`top`), `box`, `boxes`, `text`, and `spans`.
- `reflex.blood` (`reflex_types.blood`): step-burst executor (`desktop_run`), autonomous pure-`d1` goal loop (`desktop_do`), loop detector ring, and freshness guards.
- `script.blood` (`script_types.blood`): in-process PsychoScript VM exposing `desktop.*` and `d1.*` over `Desktop` + `Decider`.
- `cli.blood` & `mcp.blood`: terminal CLI and 5-tool stdio MCP server.

## Known limitations

- Currently ships with Linux `x86_64` Wayland backends (`argos`, `bleed` and `niri`).
- `DesktopNiri` relies on `zwlr_screencopy_manager_v1`, `zwlr_virtual_pointer_manager_v1`, and `zwp_virtual_keyboard_manager_v1`.
- `Desktop.Bleed` checks freshness until the first pause of the input: what the target draws after that may be its answer to the input. A held gesture (`Drag`, `Path`) contains pauses, so its guard covers the move to the start point and is dropped before the press. So redraws that the gesture itself causes during the hold do not abort it before the release. Changes from elsewhere during the hold go unchecked too. A frame of a window with a HiDPI GPU buffer has more pixels than the window has points, and `bleed` does not tell the ratio, so points are right at scale 1 only.
- Optional local `d1-2B` Tier 0 sidecar (`sidecar/sidecar.py`) requires a CUDA GPU and PyTorch + `transformers`; hosted `d1.3` / `d1.3-ultra` require `LIQUID_API_KEY`.

## Contributing

Pull requests are welcome. Because core execution sits strictly behind `service Desktop`, new platform backends do not need to touch `reflex.blood` or `script.blood` — contributions for **Windows**, **macOS**, **X11**, and additional Wayland compositors (Hyprland, Sway, River, KDE, GNOME) are especially welcome. Please keep `blood check`, `blood test`, memory-scrubbed tests, `blood lint`, and `skybleed conformance` passing for any new backend.

## License

MIT. See [LICENSE](LICENSE).
