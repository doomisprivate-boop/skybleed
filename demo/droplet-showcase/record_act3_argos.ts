// Act 3: Headless parallel punchline (--backend argos + 2x2 infinite canvas at 1080p60)
// Runs the exact same skybleed binary concurrently across 4 headless dark-mode Excalidraw
// windows in 2 argos sessions, drawing the twin Blood + Liquid d1 droplets simultaneously
// while argos record-canvas captures the live 2D infinite canvas at true 1080p60 CFR.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SCRATCH = "/home/ribelo/.config/mr-robot-host/scratch/r-cMH5a8ifZ61W";
const DEMO = "/home/ribelo/projects/ribelo/skybleed/demo/droplet-showcase";
const RAW = DEMO + "/raw";
const ARGOS = SCRATCH + "/argos-v004-rel";
const SKY = SCRATCH + "/skybleed-fix-rel";
const KEY = readFileSync(SCRATCH + "/.showcase_liquid_key", "utf8").trim();

const dir = "/tmp/act3-argos-" + Date.now();
mkdirSync(dir, { recursive: true });
mkdirSync(RAW, { recursive: true });

const sessions = ["agent-1", "agent-2"];
const daemons: any[] = [];

async function startSession(name: string) {
  const proc = Bun.spawn([ARGOS, "--session", name, "start", "--runtime-dir", dir, "--exit-on-stdin-eof"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  });
  const r = proc.stdout.getReader();
  await r.read();
  r.releaseLock();
  daemons.push(proc);
  return dir + "/" + name + "/agent.sock";
}

function runArgos(sock: string, ...a: string[]) {
  const r = spawnSync(ARGOS, ["--socket", sock, ...a], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("argos " + a[0] + ": " + r.stderr + r.stdout);
  return r.stdout.trim();
}

async function spawnExcalidraw(sock: string, expectedCount: number) {
  runArgos(sock, "spawn", "--", "google-chrome-stable", "--kiosk", "--app=https://excalidraw.com");
  let wins: any[] = [];
  for (let i = 0; i < 120; i++) {
    await Bun.sleep(150);
    wins = JSON.parse(runArgos(sock, "windows")).result.filter((w: any) => /Excalidraw/.test(w.title || ""));
    if (wins.length >= expectedCount) break;
  }
  if (wins.length < expectedCount) throw new Error("Expected " + expectedCount + " Excalidraw windows, got " + wins.length);
  const w = wins[wins.length - 1];
  const wid = String(w.win_id);
  await Bun.sleep(1200);
  runArgos(sock, "resize", wid, "1280", "800");
  runArgos(sock, "wait-idle", wid, "--quiet-ms", "600", "--timeout-ms", "8000");
  // Toggle Excalidraw dark mode cleanly via Alt+Shift+D
  runArgos(sock, "key", wid, "d", "--mods", "Alt,Shift");
  runArgos(sock, "wait-idle", wid, "--quiet-ms", "400", "--timeout-ms", "4000");
  return w.win_id as number;
}

try {
  const socks = await Promise.all(sessions.map((s) => startSession(s)));
  // Spawn 2 Excalidraw windows per session -> crisp 2x2 wall of 4 windows
  const targets: { session: string; sock: string; winId: number }[] = [];
  for (let si = 0; si < sessions.length; si++) {
    const w1 = await spawnExcalidraw(socks[si], 1);
    const w2 = await spawnExcalidraw(socks[si], 2);
    targets.push({ session: sessions[si], sock: socks[si], winId: w1 });
    targets.push({ session: sessions[si], sock: socks[si], winId: w2 });
  }
  console.log("All 4 Excalidraw dark-mode windows ready:", JSON.stringify(targets.map((t) => `${t.session}:win:${t.winId}`)));

  const outMp4 = RAW + "/act3-argos-parallel.mp4";
  // Record 15s at 1920x1080 @ 60fps directly from the live 2D infinite canvas
  const rec = Bun.spawn([
    ARGOS,
    "record-canvas",
    "--out", outMp4,
    "--sessions", sessions.join(","),
    "--runtime-dir", dir,
    "--fps", "60",
    "--width", "1920",
    "--height", "1080",
    "--duration-ms", "14500",
  ], { stdout: "pipe", stderr: "pipe" });

  // Brief calm hold on the 4 blank dark canvases so viewer sees the 2x2 grid first
  await Bun.sleep(1200);

  // Fire all 4 skybleed eval processes simultaneously in parallel!
  const wallT0 = performance.now();
  const runs = await Promise.all(targets.map(async (t, idx) => {
    const t0 = performance.now();
    const p = Bun.spawn([
      SKY,
      "eval",
      "--backend", "argos",
      "--socket", t.sock,
      "--target", "win:" + t.winId,
      "--args", JSON.stringify({ width: 1280, height: 800 }),
      "--file", DEMO + "/act2_droplets.ts",
    ], {
      env: { ...process.env, LIQUID_API_KEY: KEY },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    const rc = await p.exited;
    let json: any = null;
    try { json = JSON.parse(out.trim()); } catch {}
    return {
      idx,
      session: t.session,
      winId: t.winId,
      rc,
      wall_ms: Math.round(performance.now() - t0),
      ok: json?.ok ?? false,
      decider_calls: json?.decider_calls ?? 0,
      cost_usd: json?.total_cost_usd ?? 0,
      events_applied: json?.events_applied ?? 0,
      error: json?.error ?? (rc !== 0 ? err.trim() : null),
    };
  }));
  const parallelWallMs = Math.round(performance.now() - wallT0);
  console.log("4 parallel skybleed runs finished in", parallelWallMs + "ms:", JSON.stringify(runs, null, 2));

  const [recOut, recErr] = await Promise.all([new Response(rec.stdout).text(), new Response(rec.stderr).text()]);
  const recRc = await rec.exited;
  console.log("record-canvas exit:", recRc, recOut.trim(), recErr.trim());

  // Extract final frame PNG from act3-argos-parallel.mp4 for visual verification
  const finalPng = RAW + "/act3-argos-parallel-final.png";
  spawnSync("ffmpeg", ["-y", "-sseof", "-0.5", "-i", outMp4, "-frames:v", "1", finalPng], { stdio: "inherit" });

  writeFileSync(RAW + "/act3-metrics.json", JSON.stringify({
    act: "act3-argos-parallel",
    mp4: outMp4,
    still: finalPng,
    parallel_wall_ms: parallelWallMs,
    windows: 4,
    sessions: 2,
    total_decider_calls: runs.reduce((s, r) => s + r.decider_calls, 0),
    total_cost_usd: +runs.reduce((s, r) => s + r.cost_usd, 0).toFixed(8),
    total_events_applied: runs.reduce((s, r) => s + r.events_applied, 0),
    all_ok: runs.every((r) => r.rc === 0 && r.ok),
    runs,
  }, null, 2));

  if (recRc !== 0 || !runs.every((r) => r.rc === 0 && r.ok)) {
    process.exitCode = 1;
  }
} finally {
  for (const d of daemons) {
    try { d.stdin.end(); } catch {}
    await d.exited.catch(() => {});
  }
  rmSync(dir, { recursive: true, force: true });
}
