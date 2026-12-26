// Live niri 1080p60 raw capture for Act 4: pure-d1 Google Flights search (zero CDP/DOM, zero PsychoScript, zero hardcoded coords)
// Runs on a clean empty workspace on HDMI-A-2 (1920x1080 @ 1.0x), hides all personal windows, and restores focus cleanly.
import { spawnSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SCRATCH = "/home/ribelo/.config/mr-robot-host/scratch/r-cMH5a8ifZ61W";
const DEMO = "/home/ribelo/projects/ribelo/skybleed/demo/droplet-showcase";
const RAW = DEMO + "/raw";
const SKY = SCRATCH + "/skybleed-act4-rel";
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

const dir = SCRATCH + "/niri-act4-" + Date.now();
mkdirSync(dir, { recursive: true });
mkdirSync(RAW, { recursive: true });

// Record owner's exact focus state before touching anything
const origWins: any[] = niriJson(["windows"]);
const origFocused = origWins.find((w) => w.is_focused);
const origWorkspaces: any[] = niriJson(["workspaces"]);
const origActiveWs = origWorkspaces.find((w) => w.is_focused);
const outputs: Record<string, any> = niriJson(["outputs"]);

const targetOutput = outputs["HDMI-A-2"] ? "HDMI-A-2" : Object.keys(outputs)[0];
const outInfo = outputs[targetOutput];
console.log(`Target output: ${targetOutput} (${outInfo.logical.width}x${outInfo.logical.height} @ ${outInfo.logical.scale}x), origFocused: ${origFocused?.id} (${origFocused?.app_id})`);

const procs: any[] = [];
function track(p: any) { procs.push(p); return p; }
function killAll(list: any[]) {
  for (const p of list) { try { p.kill("SIGTERM"); } catch {} }
}

function startRecorder(outFile: string) {
  return spawn("wf-recorder", [
    "-o", targetOutput,
    "-r", "60",
    "-c", "libx264",
    "-p", "preset=veryfast",
    "-p", "crf=16",
    "-f", outFile,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "pipe"] });
}

async function stopRecorder(p: any) {
  try { p.kill("SIGINT"); } catch {}
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch {} resolve(); }, 5000);
    p.on("exit", () => { clearTimeout(t); resolve(); });
  });
}

try {
  // Switch to an empty workspace on targetOutput
  niriAction("focus-monitor", targetOutput);
  await Bun.sleep(200);
  const wsList: any[] = niriJson(["workspaces"]).filter((w: any) => w.output === targetOutput);
  const emptyWs = wsList.find((w: any) => w.active_window_id === null) ?? wsList[wsList.length - 1];
  niriAction("focus-workspace", String(emptyWs.idx));
  await Bun.sleep(250);

  // Start local LiquidAI/d1-2B CUDA sidecar on port 8712 (with d1.3-ultra escalation)
  const sidecarLog = dir + "/sidecar.log";
  const sidecar = track(spawn("bash", [
    "-c",
    `source '${SCRATCH}/skybleed-d1-2b/env.sh' && exec '${SCRATCH}/skybleed-d1-2b/.venv/bin/python' '/home/ribelo/projects/ribelo/skybleed/sidecar/sidecar.py' --port 8712 >'${sidecarLog}' 2>&1`,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));

  let sidecarReady = false;
  for (let i = 0; i < 80; i++) {
    await Bun.sleep(250);
    if (spawnSync("curl", ["-sf", "http://127.0.0.1:8712/health"]).status === 0) {
      sidecarReady = true;
      break;
    }
  }
  if (!sidecarReady) throw new Error("Local d1-2B sidecar did not become healthy");

  // Launch isolated fresh Chrome profile on Google Flights (English, USD, dark mode, clean app window)
  const chromeProfile = dir + "/chrome-flights";
  mkdirSync(chromeProfile, { recursive: true });
  const chrome = track(spawn("google-chrome-stable", [
    "--user-data-dir=" + chromeProfile,
    "--no-first-run",
    "--no-default-browser-check",
    "--password-store=basic",
    "--ozone-platform=wayland",
    "--force-dark-mode",
    "--app=https://www.google.com/travel/flights?hl=en&curr=USD",
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));

  let chromeWin: any = null;
  for (let i = 0; i < 100; i++) {
    await Bun.sleep(150);
    chromeWin = niriJson(["windows"]).find((w: any) => !origWins.some((o) => o.id === w.id) && (w.app_id || "").includes("chrome"));
    if (chromeWin) break;
  }
  if (!chromeWin) throw new Error("Act 4 Chrome window did not appear");
  await Bun.sleep(2200);

  // Spawn clean compact dark foot terminal beside Chrome; focus starts in terminal
  const cmdFile = dir + "/run_act4.sh";
  const resultFile = dir + "/act4_run.json";
  const errFile = dir + "/act4_run.err";
  const doneFlag = dir + "/act4.done";
  const goFlag = dir + "/act4.go";
  writeFileSync(cmdFile, `#!/usr/bin/env bash
cd '${DEMO}'
export PS1='$ '
clear
printf '$ '
while [ ! -f '${goFlag}' ]; do sleep 0.05; done
printf 'skybleed run --local --max-steps 30 --steps-json act4_steps.json\\n'
sleep 0.3
LIQUID_API_KEY='${KEY}' '${SKY}' run --local --backend niri --niri-socket '${niriEnv.NIRI_SOCKET}' --wayland-display '${niriEnv.WAYLAND_DISPLAY}' --target 'output:${targetOutput}' --max-steps 30 --steps-json '${DEMO}/act4_steps.json' > '${resultFile}' 2> '${errFile}'
rc=$?
tail -n 16 '${errFile}'
touch '${doneFlag}'
sleep 6
`, { mode: 0o700 });

  const term = track(spawn("foot", [
    "--config", "/dev/null",
    "-o", "colors.background=0c0c0f",
    "-o", "colors.foreground=d8d8e0",
    "-o", "font=monospace:size=10",
    "--title", "skybleed",
    "--", "bash", cmdFile,
  ], { env: niriEnv, stdio: ["ignore", "ignore", "ignore"] }));

  let termWin: any = null;
  for (let i = 0; i < 60; i++) {
    await Bun.sleep(100);
    termWin = niriJson(["windows"]).find((w: any) => w.title === "skybleed");
    if (termWin) break;
  }
  if (!termWin) throw new Error("Act 4 terminal did not appear");

  // Size terminal ~32% and Chrome ~68% cleanly
  niriAction("focus-window", "--id", String(termWin.id));
  await Bun.sleep(150);
  niriAction("set-column-width", "32%");
  await Bun.sleep(150);
  niriAction("focus-window", "--id", String(chromeWin.id));
  await Bun.sleep(150);
  niriAction("set-column-width", "68%");
  await Bun.sleep(150);
  // Start focused in terminal so first d1 click visibly focuses Chrome!
  niriAction("focus-window", "--id", String(termWin.id));
  await Bun.sleep(400);

  // Warm up local d1-2B CUDA kernels (1-image box + 2-image noul) BEFORE recording
  const warmAsk = dir + "/warm.json";
  writeFileSync(warmAsk, JSON.stringify([{ name: "w", question: { Box: { instructions: "The blue 'Reject all' button on the Google consent page." } } }]));
  const warmLook = spawnSync(SKY, [
    "look", "--local", "--image",
    "--backend", "niri",
    "--niri-socket", niriEnv.NIRI_SOCKET!,
    "--wayland-display", niriEnv.WAYLAND_DISPLAY!,
    "--target", "output:" + targetOutput,
    "--ask-json", warmAsk,
  ], { env: niriEnv, encoding: "utf8" });
  try {
    const wl = JSON.parse(warmLook.stdout);
    if (wl?.image_png_base64) {
      const dataUrl = "data:image/png;base64," + wl.image_png_base64;
      await fetch("http://127.0.0.1:8712/decisions/v1/systemone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "d1-2B",
          state: "A 1920x1080 desktop.",
          images: [dataUrl, dataUrl],
          questions: { w: { type: "noul", instructions: "Is a browser window visible on the left?" } },
        }),
      });
    }
  } catch {}

  const preChrome = niriJson(["windows"]).find((w: any) => w.id === chromeWin.id);
  console.log("Act 4 pre-record Chrome focused:", preChrome?.is_focused, "term focused:", niriJson(["windows"]).find((w: any) => w.id === termWin.id)?.is_focused);

  const act4Raw = dir + "/act4-raw.mp4";
  const rec = startRecorder(act4Raw);
  await Bun.sleep(450);
  const t0 = performance.now();
  writeFileSync(goFlag, "go");

  for (let i = 0; i < 400; i++) {
    await Bun.sleep(150);
    try { readFileSync(doneFlag); break; } catch {}
  }
  const wallMs = Math.round(performance.now() - t0);
  // Hold cleanly on live priced flight results
  await Bun.sleep(3200);
  await stopRecorder(rec);

  const outStr = readFileSync(resultFile, "utf8").trim();
  const errStr = readFileSync(errFile, "utf8").trim();
  let j: any = null;
  try { j = JSON.parse(outStr); } catch {}
  const ok = j?.status === "Done";
  console.log(
    "Act 4 finished in", wallMs + "ms, status:", j?.status,
    "steps:", `${j?.completed_steps}/${j?.total_steps}`,
    "events:", j?.events_applied,
    "decisions:", j?.decider_calls,
    "cost:", j?.total_cost_usd,
    "\nSTDERR:\n" + errStr
  );

  const finalMp4 = RAW + "/act4-niri-flights.mp4";
  const finalPng = RAW + "/act4-niri-flights-final.png";
  const cropRes = spawnSync("ffmpeg", [
    "-y", "-i", act4Raw,
    "-vf", "crop=1860:1046:12:34,scale=1920:1080:flags=lanczos,setsar=1,fps=60",
    "-c:v", "libx264", "-preset", "medium", "-crf", "16",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    finalMp4,
  ], { encoding: "utf8" });
  if (cropRes.status !== 0) throw new Error("ffmpeg Act 4 crop failed: " + cropRes.stderr);
  spawnSync("ffmpeg", ["-y", "-sseof", "-0.4", "-i", finalMp4, "-frames:v", "1", finalPng]);

  writeFileSync(RAW + "/act4-metrics.json", JSON.stringify({
    act: "act4-niri-flights",
    mp4: finalMp4,
    still: finalPng,
    output: targetOutput,
    decider_routing: "local LiquidAI/d1-2B (RTX 5070 Ti CUDA sidecar) -> hosted d1.3-ultra escalation",
    unfocused_start: !preChrome?.is_focused,
    wall_ms: wallMs,
    ok,
    status: j?.status ?? null,
    completed_steps: j?.completed_steps ?? 0,
    total_steps: j?.total_steps ?? 0,
    decider_calls: j?.decider_calls ?? 0,
    cost_usd: j?.total_cost_usd ?? 0,
    events_applied: j?.events_applied ?? 0,
    elapsed_ms: j?.elapsed_ms ?? 0,
    events_per_sec: j?.elapsed_ms ? Number(((j.events_applied / j.elapsed_ms) * 1000).toFixed(2)) : 0,
    stderr: errStr,
    error: ok ? null : (j?.reason ?? "unknown"),
  }, null, 2));

  if (!ok) process.exitCode = 1;
} finally {
  killAll(procs);
  await Bun.sleep(500);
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
