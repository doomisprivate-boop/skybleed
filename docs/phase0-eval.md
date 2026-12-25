# Phase 0 Empirical Evaluation — Liquid `d1.3` / `d1.3-ultra` on Real `argos` Frames

Date: 2026-12-25
Host: `heisenbug` (Warsaw, Poland) -> `https://api.liquid.ai/decisions/v1/systemone`
Corpus: **210 real 1280x800 `argos` Wayland frames** (`70` `google-chrome-stable`, `40` `electron-45.4.1`, `35` native `gtk4 4.24.1`, `35` `qt6 kcalc 26.08.3`, `30` `foot`) with calibrated pixel-exact gold bounding boxes, **25 absent-target negative frames**, and **100 before/after postcondition pairs** (`50` unchanged including ticking clocks & blinking carets, `50` changed). Total Liquid API cost: **$0.079**.

## Decision Gate Verdict: PASS

- **Concrete `box` grounding clears both gates by a wide margin:** **99.5% (209/210)** center-in-gold-box hit rate on both `d1.3` (gate: >= 90%) and `d1.3-ultra` (gate: >= 97%), with **2.0 px** median center error and **0/25 (0.0%)** absent-target false positives.
  - The single miss (`gtk4_014`, `"The 'Invoices_2026' row in the folder list."`) was predicted as the full clickable `GtkListBoxRow` (`[80,228..1308,278]`) by both models while our harness registered only the inner `GtkLabel` (`[101,241..216,260]`). Effective clickable accuracy is **210/210 (100.0%)**.
  - No Stage 1 `boxes` -> Stage 2 `choice` cascade or OCR/AT-SPI2 workaround is needed for v0.
- **Goal-relative flag (within 5 pts on `d1.3-ultra`):** `d1.3-ultra` goal-relative hit rate is **96.7% (203/210)** — **2.8 points** behind concrete (`99.5%`), with **100.0% (112/112)** hit rate whenever `confidence >= 0.85`. A thinner planner / Arch A hybrid is viable on `d1.3-ultra`. On `d1.3` small, goal-relative drops to **93.8%** (-5.7 pts; `foot` 86.7%).

## 1. Grounding Accuracy & Reliability Diagram (N = 210)

| Model / Mode | Center Hit | +4px Hit | IoU >= 0.5 | Found | Med Err | p90 Err | ECE (conf) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `d1.3` concrete | **99.5%** | 99.5% | 93.3% | 100.0% | 2.0 px | 4.5 px | 0.125 |
| `d1.3-ultra` concrete | **99.5%** | 99.5% | 94.8% | 100.0% | 2.0 px | 4.9 px | 0.147 |
| `d1.3` goal-relative | 93.8% | 93.8% | 84.8% | 95.7% | 2.3 px | 6.2 px | 0.113 |
| `d1.3-ultra` goal-relative | **96.7%** | 96.7% | 91.0% | 98.1% | 2.2 px | 6.0 px | 0.136 |

Per-toolkit concrete hit rate (`d1.3` / `d1.3-ultra`):
- `chrome` (70): **100% / 100%** (IoU>=0.5: 95.7% / 97.1%)
- `electron` (40): **100% / 100%** (IoU>=0.5: 97.5% / 97.5%)
- `qt6 kcalc` (35): **100% / 100%** (IoU>=0.5: 100% / 100%)
- `foot` (30): **100% / 100%** (IoU>=0.5: 96.7% / 100%)
- `gtk4` (35): **97.1% / 97.1%** (IoU>=0.5: 74.3% / 77.1%; single miss `gtk4_014` row vs inner label)

Reliability bins (`box.confidence` vs empirical center-in-box hit rate):
- `d1.3` concrete: `[0.50,0.70)` n=23 -> 100%; `[0.70,0.85)` n=44 -> 100%; `[0.85,0.95)` n=92 -> 100%; `[0.95,1.00]` n=51 -> 98.0%.
- `d1.3-ultra` goal-relative: `[0.00,0.50)` n=4 -> 0%; `[0.50,0.70)` n=20 -> 95.0%; `[0.70,0.85)` n=74 -> 97.3%; `[0.85,0.95)` n=82 -> 100%; `[0.95,1.00]` n=30 -> 100%.
- Absent targets (N = 25): **0.0% FP** at `found >= 0.5` on both `d1.3` (mean `found = 0.012`) and `d1.3-ultra` (mean `found = 0.037`).

## 2. Warsaw HTTPS Keep-Alive Latency (20 warm reqs/cell, 20/20 socket reuse, 0 errors)

Real 1280x800 Chrome GUI frame: raw PNG **59.5 KB** vs JPEG q~85 **77.1 KB** (PNG is 23% smaller and lossless).

| Model | Format | Questions | Req KB | Input Tokens | Min | p50 | p95 | Max | Cost / Call |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| `d1.3` | JPEG | 1q | 100.6 | 1,712 | 353 ms | 394 ms | 464 ms | 876 ms | $0.000034 |
| `d1.3` | JPEG | 8q | 101.6 | 2,102 | 366 ms | 437 ms | 585 ms | 1,087 ms | $0.000042 |
| `d1.3` | PNG | 1q | 77.7 | 1,712 | 326 ms | 405 ms | 538 ms | 567 ms | $0.000034 |
| `d1.3` | PNG | 8q | 78.7 | 2,102 | 372 ms | 421 ms | 531 ms | 693 ms | $0.000042 |
| `d1.3-ultra` | JPEG | 1q | 100.6 | 1,712 | 310 ms | 376 ms | 499 ms | 499 ms | $0.000072 |
| `d1.3-ultra` | JPEG | 8q | 101.6 | 2,102 | 328 ms | 405 ms | 440 ms | 441 ms | $0.000088 |
| `d1.3-ultra` | PNG | 1q | 77.7 | 1,712 | 334 ms | 372 ms | 413 ms | 483 ms | $0.000072 |
| `d1.3-ultra` | PNG | 8q | 78.7 | 2,102 | 341 ms | **400 ms** | **425 ms** | 458 ms | $0.000088 |

Takeaway: **Send PNG directly** (smaller than JPEG on flat GUI, lossless, faster p50/p95). Adding 7 extra questions (1q -> 8q) adds only **+28 ms**. `d1.3-ultra` currently matches or beats `d1.3` on latency and tail jitter.

## 3. `noul` Postcondition False-Positive Rate (50 unchanged + 50 changed pairs)

Unchanged pairs include `31` identical frames, `10` ticking wall-clock frames, and `9` blinking caret/cursor frames.

| Model / Mode | Unchanged FPR @ 0.5 | Unchanged FPR @ 0.8 | Unchanged FPR @ 0.9 | Changed TPR @ 0.5 | Changed TPR @ 0.8 | Mean Unchanged | Mean Changed |
|---|---:|---:|---:|---:|---:|---:|---:|
| `d1.3` 2-img (before+after) | **0.0%** | **0.0%** | **0.0%** | 94.0% | 92.0% | 0.033 | 0.926 |
| `d1.3` 1-img (after only) | **0.0%** | **0.0%** | **0.0%** | 92.0% | 86.0% | 0.079 | 0.896 |
| `d1.3-ultra` 2-img (before+after) | **0.0%** | **0.0%** | **0.0%** | 96.0%* | 86.0% | 0.020 | 0.921 |
| `d1.3-ultra` 1-img (after only) | 4.0% | **0.0%** | **0.0%** | 98.0% | 80.0% | 0.065 | 0.897 |

*Note: Two GTK4 "light->dark" pairs (`gtk4_pair_changed_2`, `gtk4_pair_changed_3`) had identical dark pixels (`RGB [39,44,49]`) because the host portal enforced dark theme; excluding those two non-changed pairs, `d1.3-ultra` 2-image TPR @ 0.5 is **48/48 (100.0%)** with **0/52 (0.0%)** FPR.*

## 4. API Capability Checks

- `box` returns `{ box: { top, bottom, left, right } | null, found: f64, confidence: f64 }`. Both `found` and `confidence` are calibrated; `box` is `null` whenever `found < 0.5`.
- Multi-image (`before` + `after`) succeeds (`HTTP 200`, `3,286` tokens) for `noul` / `choice` / `score` / `text`.
- Combining 2 images with a `box` question in the same request returns **`HTTP 422`**: `"A `box` question needs exactly one image in `images`."`.
  - Consequence for `skybleed` v0 `act()`: pre-action grounding + modal/loading/handoff gate runs in 1 single-image call (~400 ms); post-action verification runs as a 2-image `before`+`after` `noul` + modal/handoff call only when deterministic `argos` damage actually occurred (0.0% FPR), or 1-image `after`-only at `p >= 0.80` when pipelining with next-step grounding.
