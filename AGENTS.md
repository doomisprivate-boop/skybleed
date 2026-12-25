# skybleed

Blood-native desktop execution layer on top of `argos` powered by Liquid AI decision models (`d1.3` / `d1.3-ultra`).

Stack: `bwl` (pure-Blood Wayland protocol/compositor) -> `argos` (headless virtual Wayland WM per agent) -> `skybleed` (verified visual execution layer). (`bleed` is reserved for the future `niri`-replacing scrollable compositor.)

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

### 1. Clean `Decider + Planner` split (Arch C)
- Keep strictly two narrow Blood `service` boundaries:
  - `Decider`: typed decision-model interface (`noul`, `choice`, `score`, `box`, `boxes`, `text`, `number`, `date`) matching the Liquid `d1.3` schema. Any model cascade (e.g. Stage 1 `boxes` candidate extraction -> Stage 2 `choice` selection) lives strictly behind `Decider` so collapsing back to single-call grounding on stronger future models is a pure layer swap.
  - `Planner`: schema-constrained micro-step planner (v2).
- Never build heavy OS/DOM workarounds (no AT-SPI2/D-Bus, no custom CDP DOM scrapers) to compensate for current model limits.

### 2. Smallest honest v0: verified micro-step executor
- Expose `act(window, referent, action, expect, risk)` over CLI and MCP (`pkg/mcp`), returning a typed `Outcome` (`Advanced | NoEffect | Unexpected | Blocked | Stale`) + calibrated confidence + evidence.
- Talk directly to `argos`'s `agent.sock` + `SCM_RIGHTS` memfd (never shell out to `argos mcp`).
- Every run writes structured JSONL traces that double as offline calibration and eval fixtures.

### 3. Deterministic guards (never model-guessed)
- Atomic `expect_seq` freshness on `argos` input ops; mismatch returns `Stale` without applying input.
- Zero damage within the quiet window is deterministically `NoEffect` (never progress).
- Loop detector ring over `(pre_tile_hash, step_id, quantised_box, post_tile_hash)` using masked/tile hashes.
- Hard budgets: per-step, per-task, planner calls, and wall-clock time.
- `Commit` risk tier requires `d1.3-ultra` or `argos handoff_request`, and is never auto-retried.
- `Done` requires a fresh settled frame, `ultra` agreement, and verifiable evidence (`text` extraction or non-visual check).
- `Type` verifies focus and reads back field text.
- Calibrate confidence thresholds per question type and risk level from real JSONL traces, never vendor defaults.

### 4. Hard NO list
Do not add: physical desktop control (`uinput`/`libei`/portals/X11/mouse hijack), voice/TTS/audio, overlay UI/orb/tray/Electron (`argos attach` is the viewer), macOS/Windows abstractions, WebRTC/video streaming, provider zoo, in-binary local inference/GPU deps, mandatory OCR/Set-of-Marks pre-passes unless Phase 0 fails, AT-SPI2/D-Bus, custom CDP DOM agents, RAG/vector memory/YAML workflow DSLs, regex over model prose, or silent fallbacks / retry-until-green loops.

## Engineering workflow

- **Contract-first development:** Vlad or `openai/gpt-6.3-astra` (`high` effort) authors all public Blood structs, enums, and `service` contracts before delegating implementation and tests to Subagents.
- **Explicit visibility, zero `unsafe`, zero shims:** Keep `pub`/`priv` explicit, zero `unsafe` in `skybleed`, and zero backward-compatibility shims or dead code.
- **Empirical discipline:** Every threshold and grounding change must be backed by real 1280x800 `argos` frame traces, never guesswork.
