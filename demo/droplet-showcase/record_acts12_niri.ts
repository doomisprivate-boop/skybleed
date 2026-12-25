// Live niri 1080p60 raw capture for Act 1 (Calc shortcuts + d1.3 chart) and Act 2 (Excalidraw Dark Mode twin droplets)
// Runs on a clean empty workspace on HDMI-A-2 (1920x1080 @ 1.0x), hides all personal windows, and restores focus cleanly.
import { spawnSync, spawn } from "node:child_process";
import { mkdirSync, copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SCRATCH = "/home/ribelo/.config/mr-robot-host/scratch/r-cMH5a8ifZ61W";
const DEMO = "/home/ribelo/projects/ribelo/skybleed/demo/droplet-showcase";
const RAW = DEMO + "/raw";
const SKY = SCRATCH + "/skybleed-fix-rel";
const BLANK = SCRATCH + "/skybleed-m3-ab/blank.ods";
const SOFFICE = "/nix/store/dmsgx4r3kj4hcvxzfaxgrp0fxshmiajv-libreoffice-26.2.1.2-wrapped/bin/soffice";
const KEY = readFileSync(SCRATCH + "/.showcase_liquid_key", "utf8").trim();

const niriEnv: Record<string, string | undefined> = {
  ...process.env,
  XDG_RUNTIME_DIR: "/run/user/1000",
  WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || "wayland-1",
};
if (!niriEnv.NIRI_SOCKET) {
  const sock = spawnSync("bash", ["-c", "ls /run/user/1000/niri.*.sock 2>/dev/null | head -n 1"], { encoding: "utf8" }).stdout.trim();
  if (sock) niriEnv.NIRI_SOCKET = sock;
}
delete niriEnv.GTK_IM_MODULE;

const niriJson = (args: string[]) => {
  const r = spawnSync("niri", ["msg", "-j", ...args], { env: niriEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error("niri " + args.join(" ") + " failed: " + r.stderr);
  return JSON.parse(r.stdout);
};
const niriAction = (...args: string[]) => {
  spawnSync("niri", ["msg", "action", ...args], { env: niriEnv, encoding: "utf8" });
};

const only = process.argv[2] ?? "all";
const dir = SCRATCH + "/niri-showcase-" + Date.now();
mkdirSync(dir, { recursive: true });
mkdirSync(RAW, { recursive: true });

// Record owner's exact focus state before touching anything
const origWins: any[] = niriJson(["windows"]);
const origFocused = origWins.find((w) => w.is_focused);
const origWorkspaces: any[] = niriJson(["workspaces"]);
const origActiveWs = origWorkspaces.find((w) => w.is_focused);
const outputs: Record<string, any> = niriJson(["outputs"]);

// Prefer HDMI-A-2 (native 1920x1080 @ scale 1.0); fallback to first available output
const targetOutput = outputs["HDMI-A-2"] ? "HDMI-A-2" : Object.keys(outputs)[0];
const outInfo = outputs[targetOutput];
const outW = outInfo.logical.width;
const outH = outInfo.logical.height;
console.log(`Target output: ${targetOutput} (${outW}x${outH} @ ${outInfo.logical.scale}x), origFocused: ${origFocused?.id} (${origFocused?.app_id})`);

const procs: any[] = [];
function track(p: any) { procs.push(p); return p; }
function killAll(list: any[]) {
  for (const p of list) { try { p.kill("SIGTERM"); } catch {} }
}

function startRecorder(outFile: string) {
  // Record native 60fps H.264 on targetOutput
  const p = spawn("wf-recorder", [
    "-o", targetOutput,
    "-r", "60",
    "-c", "libx264",
    "-p", "preset=veryfast",
    "-p", "crf=16",
    "-f", outFile,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "pipe"] });
  return p;
}

async function stopRecorder(p: any) {
  try { p.kill("SIGINT"); } catch {}
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch {} resolve(); }, 5000);
    p.on("exit", () => { clearTimeout(t); resolve(); });
  });
}

function normalizeCfr60(rawFile: string, finalFile: string) {
  // Normalize wf-recorder VFR/timestamps to clean 1920x1080 60/1 CFR yuv420p MP4
  const r = spawnSync("ffmpeg", [
    "-y", "-i", rawFile,
    "-vf", "scale=1920:1080:flags=lanczos,fps=60",
    "-c:v", "libx264", "-preset", "medium", "-crf", "16",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    finalFile,
  ], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("ffmpeg normalize failed: " + r.stderr);
}

try {
  // Switch to an empty workspace on targetOutput
  niriAction("focus-monitor", targetOutput);
  await Bun.sleep(200);
  const wsList: any[] = niriJson(["workspaces"]).filter((w: any) => w.output === targetOutput);
  const emptyWs = wsList.find((w: any) => w.active_window_id === null) ?? wsList[wsList.length - 1];
  niriAction("focus-workspace", String(emptyWs.idx));
  await Bun.sleep(250);

  // =========================================================================
  // ACT 1: Clean dark terminal beside LibreOffice Calc on empty niri workspace
  // =========================================================================
  let act1Json: any = { ok: true };
  if (only === "all" || only === "act1") {
  const act1Procs: any[] = [];
  const sheet = dir + "/benchmark.ods";
  copyFileSync(BLANK, sheet);

  // Spawn LibreOffice Calc first
  const calc = track(spawn(SOFFICE, [
    "--norestore", "--nologo",
    "-env:UserInstallation=file://" + dir + "/lo",
    "--calc", sheet,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));
  act1Procs.push(calc);

  let calcWin: any = null;
  for (let i = 0; i < 90; i++) {
    await Bun.sleep(150);
    calcWin = niriJson(["windows"]).find((w: any) => (w.title || "").includes("benchmark.ods"));
    if (calcWin) break;
  }
  if (!calcWin) throw new Error("Act 1 Calc window did not appear");
  await Bun.sleep(1200);

  // Spawn clean minimal dark terminal beside Calc; focus starts in this terminal!
  const cmdFile = dir + "/run_act1.sh";
  const resultFile = dir + "/act1_eval.json";
  const doneFlag = dir + "/act1.done";
  writeFileSync(cmdFile, `#!/usr/bin/env bash
export PS1='$ '
clear
printf '$ skybleed eval --backend niri --target niri:%s --file act1_calc.ts\\n' '${calcWin.id}'
sleep 0.9
LIQUID_API_KEY='${KEY}' '${SKY}' eval --backend niri --niri-socket '${niriEnv.NIRI_SOCKET}' --wayland-display '${niriEnv.WAYLAND_DISPLAY}' --target 'niri:${calcWin.id}' --args '{"calc_target":"niri:${calcWin.id}"}' --file '${DEMO}/act1_calc.ts' > '${resultFile}' 2>&1
rc=$?
echo "exit: $rc"
cat '${resultFile}' | head -c 260
echo ""
touch '${doneFlag}'
sleep 4
`, { mode: 0o700 });

  // Wait before launching terminal until recorder is ready? No — open terminal waiting on a start signal so terminal + Calc sit cleanly side-by-side!
  const goFlag = dir + "/act1.go";
  writeFileSync(cmdFile, `#!/usr/bin/env bash
export PS1='$ '
clear
printf '$ '
while [ ! -f '${goFlag}' ]; do sleep 0.05; done
printf 'skybleed eval --backend niri --target niri:%s --file act1_calc.ts\\n' '${calcWin.id}'
sleep 0.6
LIQUID_API_KEY='${KEY}' '${SKY}' eval --backend niri --niri-socket '${niriEnv.NIRI_SOCKET}' --wayland-display '${niriEnv.WAYLAND_DISPLAY}' --target 'niri:${calcWin.id}' --args '{"calc_target":"niri:${calcWin.id}"}' --file '${DEMO}/act1_calc.ts' > '${resultFile}' 2> '${dir}/act1_eval.err'
rc=$?
cat '${dir}/act1_eval.err'
touch '${doneFlag}'
sleep 6
`, { mode: 0o700 });

  const term = track(spawn("foot", [
    "--config", "/dev/null",
    "-o", "colors.background=0c0c0f",
    "-o", "colors.foreground=d8d8e0",
    "-o", "font=monospace:size=11",
    "--title", "skybleed",
    "--", "bash", cmdFile,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));
  act1Procs.push(term);

  let termWin: any = null;
  for (let i = 0; i < 60; i++) {
    await Bun.sleep(100);
    termWin = niriJson(["windows"]).find((w: any) => w.title === "skybleed");
    if (termWin) break;
  }
  if (!termWin) throw new Error("Act 1 terminal did not appear");
  // Size terminal narrower (~34%) and Calc wider (~66%) so both fit cleanly on 1920x1080 with zero scrolling
  niriAction("focus-window", "--id", String(termWin.id));
  await Bun.sleep(150);
  niriAction("set-column-width", "32%");
  await Bun.sleep(150);
  niriAction("focus-window", "--id", String(calcWin.id));
  await Bun.sleep(150);
  niriAction("set-column-width", "68%");
  await Bun.sleep(150);
  // Put focus firmly in the terminal BEFORE starting recording so unfocused->Calc focus-wait is visibly proven!
  niriAction("focus-window", "--id", String(termWin.id));
  await Bun.sleep(400);

  const preCalc = niriJson(["windows"]).find((w: any) => w.id === calcWin.id);
  console.log("Act 1 pre-record Calc focused:", preCalc?.is_focused, "term focused:", niriJson(["windows"]).find((w: any) => w.id === termWin.id)?.is_focused);

  const act1Raw = dir + "/act1-raw.mp4";
  const rec1 = startRecorder(act1Raw);
  await Bun.sleep(600);
  const act1T0 = performance.now();
  writeFileSync(goFlag, "go");

  for (let i = 0; i < 240; i++) {
    await Bun.sleep(150);
    try {
      readFileSync(doneFlag);
      break;
    } catch {}
  }
  const act1WallMs = Math.round(performance.now() - act1T0);
  await Bun.sleep(2400); // Clean 2.4s hold on the finished Calc bar chart
  await stopRecorder(rec1);

  const act1Out = readFileSync(resultFile, "utf8").trim();
  const act1Err = readFileSync(dir + "/act1_eval.err", "utf8").trim();
  let act1JsonInner: any = null;
  try { act1JsonInner = JSON.parse(act1Out); } catch {}
  act1Json = act1JsonInner;
  console.log("Act 1 finished in", act1WallMs + "ms, ok:", act1Json?.ok, "decisions:", act1Json?.decider_calls, "err:", act1Err);

  const act1FinalMp4 = RAW + "/act1-niri-calc.mp4";
  const act1FinalPng = RAW + "/act1-niri-calc-final.png";
  // Crop out top status bar (34px) and tiny outer edges at exact 16:9 -> 1920x1080 60/1 CFR
  const cropRes = spawnSync("ffmpeg", [
    "-y", "-i", act1Raw,
    "-vf", "crop=1860:1046:12:34,scale=1920:1080:flags=lanczos,fps=60",
    "-c:v", "libx264", "-preset", "medium", "-crf", "16",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    act1FinalMp4,
  ], { encoding: "utf8" });
  if (cropRes.status !== 0) throw new Error("ffmpeg Act 1 crop failed: " + cropRes.stderr);
  spawnSync("ffmpeg", ["-y", "-sseof", "-0.4", "-i", act1FinalMp4, "-frames:v", "1", act1FinalPng]);
  writeFileSync(RAW + "/act1-metrics.json", JSON.stringify({
    act: "act1-niri-calc",
    mp4: act1FinalMp4,
    still: act1FinalPng,
    output: targetOutput,
    unfocused_start: !preCalc?.is_focused,
    wall_ms: act1WallMs,
    ok: act1Json?.ok ?? false,
    decider_calls: act1Json?.decider_calls ?? 0,
    cost_usd: act1Json?.total_cost_usd ?? 0,
    events_applied: act1Json?.events_applied ?? 0,
    elapsed_ms: act1Json?.elapsed_ms ?? 0,
    stderr: act1Err,
    error: act1Json?.error ?? null,
  }, null, 2));

  // Cleanly close Act 1 windows
  killAll(act1Procs);
  await Bun.sleep(600);
  for (const p of act1Procs) { try { p.kill("SIGKILL"); } catch {} }
  await Bun.sleep(500);
  }

  // =========================================================================
  // ACT 2: Excalidraw Dark Mode fullscreen on empty niri workspace
  // =========================================================================
  let act2Json: any = { ok: true };
  if (only === "all" || only === "act2") {
  const chromeProfile = dir + "/chrome-excal";
  mkdirSync(chromeProfile, { recursive: true });
  const chrome = track(spawn("google-chrome-stable", [
    "--user-data-dir=" + chromeProfile,
    "--no-first-run",
    "--no-default-browser-check",
    "--password-store=basic",
    "--ozone-platform=wayland",
    "--kiosk",
    "--app=https://excalidraw.com",
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));

  let excalWin: any = null;
  for (let i = 0; i < 100; i++) {
    await Bun.sleep(150);
    excalWin = niriJson(["windows"]).find((w: any) => /Excalidraw/.test(w.title || "") && !origWins.some((o) => o.id === w.id));
    if (excalWin) break;
  }
  if (!excalWin) throw new Error("Act 2 Excalidraw window did not appear");
  await Bun.sleep(2000);

  // Focus & ensure fullscreen (kiosk mode avoids Chrome's "To exit full screen, press Esc" toast!)
  niriAction("focus-window", "--id", String(excalWin.id));
  await Bun.sleep(200);
  const fw = niriJson(["windows"]).find((w: any) => w.id === excalWin.id);
  if (fw && fw.layout?.window_size?.[0] < outW) {
    niriAction("fullscreen-window");
    await Bun.sleep(4500); // If fullscreen toggled manually, let Chrome's toast fade out completely
  }

  // Toggle dark mode via skybleed (zero-d1) BEFORE starting capture so Act 2 opens on obsidian dark canvas!
  spawnSync(SKY, [
    "eval",
    "--backend", "niri",
    "--niri-socket", niriEnv.NIRI_SOCKET!,
    "--wayland-display", niriEnv.WAYLAND_DISPLAY!,
    "--target", "niri:" + excalWin.id,
    "--code", 'desktop.key("alt+shift+d"); desktop.settle({ quiet_ms: 400, timeout_ms: 2500 }); return "dark";',
  ], { env: { ...niriEnv, LIQUID_API_KEY: "" }, encoding: "utf8" });
  await Bun.sleep(600);

  const act2Raw = dir + "/act2-raw.mp4";
  const rec2 = startRecorder(act2Raw);
  await Bun.sleep(900); // Calm hold on pristine dark Excalidraw canvas

  const act2T0 = performance.now();
  const res2 = spawnSync(SKY, [
    "eval",
    "--backend", "niri",
    "--niri-socket", niriEnv.NIRI_SOCKET!,
    "--wayland-display", niriEnv.WAYLAND_DISPLAY!,
    "--target", "niri:" + excalWin.id,
    "--args", JSON.stringify({ width: outW, height: outH }),
    "--file", DEMO + "/act2_droplets.ts",
  ], { env: { ...niriEnv, LIQUID_API_KEY: KEY }, encoding: "utf8" });
  const act2WallMs = Math.round(performance.now() - act2T0);
  await Bun.sleep(2500); // Clean 2.5s hold on finished twin droplets
  await stopRecorder(rec2);

  let act2JsonInner: any = null;
  try { act2JsonInner = JSON.parse(res2.stdout.trim()); } catch {}
  act2Json = act2JsonInner;
  console.log("Act 2 finished in", act2WallMs + "ms, rc:", res2.status, "ok:", act2Json?.ok, "decisions:", act2Json?.decider_calls, "err:", res2.stderr.trim());

  const act2FinalMp4 = RAW + "/act2-niri-droplets.mp4";
  const act2FinalPng = RAW + "/act2-niri-droplets-final.png";
  normalizeCfr60(act2Raw, act2FinalMp4);
  spawnSync("ffmpeg", ["-y", "-sseof", "-0.4", "-i", act2FinalMp4, "-frames:v", "1", act2FinalPng]);
  writeFileSync(RAW + "/act2-metrics.json", JSON.stringify({
    act: "act2-niri-droplets",
    mp4: act2FinalMp4,
    still: act2FinalPng,
    output: targetOutput,
    wall_ms: act2WallMs,
    ok: act2Json?.ok ?? false,
    decider_calls: act2Json?.decider_calls ?? 0,
    cost_usd: act2Json?.total_cost_usd ?? 0,
    events_applied: act2Json?.events_applied ?? 0,
    elapsed_ms: act2Json?.elapsed_ms ?? 0,
    stderr: res2.stderr.trim(),
    error: act2Json?.error ?? null,
  }, null, 2));

  try { chrome.kill("SIGTERM"); } catch {}
  await Bun.sleep(500);
  try { chrome.kill("SIGKILL"); } catch {}
  }

  if (!act1Json?.ok || !act2Json?.ok) {
    process.exitCode = 1;
  }
} finally {
  killAll(procs);
  await Bun.sleep(300);
  for (const p of procs) { try { p.kill("SIGKILL"); } catch {} }
  // Restore Rafał's exact workspace and focused window
  if (origFocused) {
    niriAction("focus-window", "--id", String(origFocused.id));
  } else if (origActiveWs) {
    niriAction("focus-monitor", origActiveWs.output);
    niriAction("focus-workspace", String(origActiveWs.idx));
  }
  rmSync(dir, { recursive: true, force: true });
}
