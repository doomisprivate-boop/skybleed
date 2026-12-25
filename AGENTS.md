# skybleed

Blood-native pure-MCP & CLI verified desktop reflex runner powered by Liquid AI decision models (`d1-2B` local Tier 0 sidecar / `d1.3` / `d1.3-ultra`).

Stack: `bwl` (pure-Blood Wayland protocol/compositor) -> `argos` (headless virtual Wayland WM per agent) -> `skybleed` (verified visual reflex executor). (`bleed` is reserved for the future `niri`-replacing scrollable compositor.)

## Dev environment & verification

```sh
nix develop --accept-flake-config -c blood check
nix develop --accept-flake-config -c blood test
nix develop --accept-flake-config -c blood lint
```

Run memory-scrubbed tests before finishing a milestone:

```sh
BLOOD_RT_SCRUB=1 BLOOD_RT_NOCACHE=1 nix develop --accept-flake-config -c blood test
```

## Architecture & invariants

### 1. Pure MCP reflex runner (zero internal LLM planner)
- `skybleed` NEVER contains an internal LLM planner or LLM provider harness. The external calling agent (Codex, Claude Code, OpenCode, Mr. Robot, etc.) IS the planner.
- Keep strictly two narrow Blood `service` boundaries:
  - `Decider`: typed decision-model interface (`noul`, `choice`, `score`, `box`, `boxes`, `text`, `number`, `date`) matching the Liquid `d1` schema. Local `LiquidAI/d1-2B` runs as a tiny external loopback HTTP sidecar (PyTorch+`transformers` CUDA), keeping the Blood binary 100% pure Blood with zero GPU/Python deps, with optional hosted `d1.3` / `d1.3-ultra` escalation behind `Decider`.
  - `Desktop`: capability-explicit desktop surface abstraction (`Desktop.Argos` first-class over `agent.sock` + `SCM_RIGHTS` memfd; `Desktop.Niri` via `bwl` Wayland client bindings + `$NIRI_SOCKET`, and future `Desktop.Bleed`). Core executor code never names a backend directly.
- Never build heavy OS/DOM workarounds (no AT-SPI2/D-Bus, no custom CDP DOM scrapers).

### 2. Verified reflex execution & plan caching
- Expose verified step/batch/replay execution over CLI and MCP (`pkg/mcp` stdio), returning typed outcomes + calibrated confidence + evidence + structured handback state.
- Every run appends a structured JSONL trace/journal that doubles as offline calibration, eval fixtures, replayable cached plans, and input to the optional `pkg/ui` inspector.

### 3. Deterministic guards (never model-guessed)
- Atomic `expect_seq` freshness on `argos` input ops (with region-scoped `damage_rects` + exact pixel-diff off-target noise check so blinking carets and no-op repaints do not spuriously fail while any target-overlapping or >2% change stays `Stale`).
- Zero damage within the quiet window is deterministically `NoEffect` (never progress).
- Loop detector ring over `(pre_tile_hash, step_id, quantised_box, post_tile_hash)` using masked 8x8 BLAKE3 tile hashes.
- Hard budgets: per-step, per-task, decider calls, and wall-clock time.
- `Commit` risk tier requires `d1.3-ultra` or human handoff, and is never auto-retried.
- `Done` requires a fresh settled frame, `ultra` agreement, and verifiable evidence (`evidence_box`, `text`, or non-visual check).
- `Type` verifies focus atomically via `input_batch` and checks visible pixels via an independent `noul` `field_matches` question.
- Calibrate confidence thresholds per question type and risk level from real JSONL traces, never vendor defaults.

### 4. Hard NO list
Do not add: internal LLM planners or LLM provider zoos, `uinput`/`libei`/portal/X11 mouse hijack or `grim`/`wtype` subprocess wrappers, voice/TTS/audio, Electron/tray/orb overlays (any optional inspector uses Blood's native `pkg/ui` in a cleanly separated target so the headless core binary stays zero-GUI), macOS/Windows abstractions, WebRTC/video streaming, in-binary local inference/GPU deps, AT-SPI2/D-Bus, custom CDP DOM scrapers, RAG/vector memory/YAML workflow DSLs, regex over model prose, or silent fallbacks / retry-until-green loops.

## Engineering workflow

- **Contract-first development:** Vlad or `openai/gpt-6.3-astra` (`high` effort) authors all public Blood structs, enums, and `service` contracts before delegating implementation and tests to Subagents.
- **Explicit visibility, zero `unsafe`, zero shims:** Keep `pub`/`priv` explicit, zero `unsafe` in `skybleed`, and zero backward-compatibility shims or dead code.
- **Empirical discipline:** Every threshold and grounding change must be backed by real 1280x800 frame traces, never guesswork.
