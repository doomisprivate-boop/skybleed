// Headless argos rehearsal for Act 1 (Calc) and Act 2 (Excalidraw Dark Mode twin droplets)
// Visually verifies exact layout, d1.3 grounding, and rendered PNGs before live niri capture.
import { spawnSync, spawn } from "node:child_process";
import { mkdirSync, copyFileSync, readFileSync, rmSync } from "node:fs";

const SCRATCH = "/home/ribelo/.config/mr-robot-host/scratch/r-cMH5a8ifZ61W";
const DEMO = "/home/ribelo/projects/ribelo/skybleed/demo/droplet-showcase";
const ARGOS = SCRATCH + "/argos-v004-rel";
const SKY = SCRATCH + "/skybleed-fix-rel";
const BLANK = SCRATCH + "/skybleed-m3-ab/blank.ods";
const SOFFICE = "/nix/store/dmsgx4r3kj4hcvxzfaxgrp0fxshmiajv-libreoffice-26.2.1.2-wrapped/bin/soffice";
const KEY = readFileSync(SCRATCH + "/.showcase_liquid_key", "utf8").trim();

const only = process.argv[2] ?? "all";
const dir = "/tmp/rehearse-showcase-" + Date.now();
mkdirSync(dir, { recursive: true });
const sock = dir + "/s/agent.sock";

const daemon = Bun.spawn([ARGOS, "--session", "s", "start", "--runtime-dir", dir, "--exit-on-stdin-eof"], {
  stdin: "pipe",
  stdout: "pipe",
  stderr: "ignore",
});
const reader = daemon.stdout.getReader();
await reader.read();
reader.releaseLock();

const runArgos = (...a: string[]) => {
  const r = spawnSync(ARGOS, ["--socket", sock, ...a], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("argos " + a[0] + ": " + r.stderr + r.stdout);
  return r.stdout.trim();
};

const info = JSON.parse(runArgos("session-info")).result;

try {
  if (only === "all" || only === "act1") {
    const sheet = dir + "/bench.ods";
    copyFileSync(BLANK, sheet);
    const env = { ...process.env };
    delete env.GTK_IM_MODULE;
    const calc = spawn(SOFFICE, ["--norestore", "--nologo", "-env:UserInstallation=file://" + dir + "/lo", "--calc", sheet], {
      env: { ...env, WAYLAND_DISPLAY: info.wayland_display, XDG_RUNTIME_DIR: dir + "/s/wayland" },
      stdio: ["ignore", "ignore", "ignore"],
    });
    let win: any = null;
    for (let i = 0; i < 80; i++) {
      await Bun.sleep(150);
      win = JSON.parse(runArgos("windows")).result?.find((w: any) => w.title?.includes("bench.ods"));
      if (win) break;
    }
    if (!win) throw new Error("Calc did not map");
    runArgos("resize", String(win.win_id), "1280", "800");
    runArgos("wait-idle", String(win.win_id), "--quiet-ms", "600", "--timeout-ms", "6000");

    const t0 = performance.now();
    const res = spawnSync(SKY, [
      "eval",
      "--backend", "argos",
      "--socket", sock,
      "--target", "win:" + win.win_id,
      "--args", JSON.stringify({ calc_target: "win:" + win.win_id }),
      "--file", DEMO + "/act1_calc.ts",
    ], { env: { ...process.env, LIQUID_API_KEY: KEY }, encoding: "utf8" });
    console.log("Act 1 rehearsal:", res.status, Math.round(performance.now() - t0) + "ms", res.stdout.trim(), res.stderr.trim());
    runArgos("shot", String(win.win_id), "--out", DEMO + "/raw/rehearsal-act1.png");
    calc.kill("SIGTERM");
    await Bun.sleep(400);
    calc.kill("SIGKILL");
  }

  if (only === "all" || only === "act2") {
    for (const w of JSON.parse(runArgos("windows")).result) {
      try { runArgos("close", String(w.win_id)); } catch {}
    }
    await Bun.sleep(400);
    runArgos("spawn", "--", "google-chrome-stable", "--kiosk", "--app=https://excalidraw.com");
    let win: any = null;
    for (let i = 0; i < 100; i++) {
      await Bun.sleep(150);
      win = JSON.parse(runArgos("windows")).result?.find((w: any) => /Excalidraw/.test(w.title || ""));
      if (win) break;
    }
    if (!win) throw new Error("Excalidraw did not map");
    const wid = String(win.win_id);
    await Bun.sleep(1500);
    runArgos("resize", wid, "1280", "800");
    runArgos("wait-idle", wid, "--quiet-ms", "700", "--timeout-ms", "8000");

    // Toggle Excalidraw dark mode via Alt+Shift+D
    runArgos("key", wid, "d", "--mods", "Alt,Shift");
    runArgos("wait-idle", wid, "--quiet-ms", "400", "--timeout-ms", "4000");
    runArgos("shot", wid, "--out", DEMO + "/raw/rehearsal-act2-before.png");

    const t0 = performance.now();
    const res = spawnSync(SKY, [
      "eval",
      "--backend", "argos",
      "--socket", sock,
      "--target", "win:" + wid,
      "--args", JSON.stringify({ width: 1280, height: 800 }),
      "--file", DEMO + "/act2_droplets.ts",
    ], { env: { ...process.env, LIQUID_API_KEY: KEY }, encoding: "utf8" });
    console.log("Act 2 rehearsal:", res.status, Math.round(performance.now() - t0) + "ms", res.stdout.trim(), res.stderr.trim());
    runArgos("shot", wid, "--out", DEMO + "/raw/rehearsal-act2.png");
  }
} finally {
  daemon.stdin.end();
  await daemon.exited;
  rmSync(dir, { recursive: true, force: true });
}
