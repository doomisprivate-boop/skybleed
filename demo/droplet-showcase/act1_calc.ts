// Act 1: Native LibreOffice Calc benchmark table (pure-Blood PsychoScript shortcuts, zero d1)
// followed by Liquid d1.3 visual grounding to click Insert Chart -> Finish.

const targets0 = desktop.targets().targets;
const calcTarget = targets0.find((t) => t.id.value === args.calc_target) ?? targets0.find((t) => /calc/i.test(t.title));
if (!calcTarget) throw new Error("Calc target not found");
desktop.use(calcTarget.id.value);

// 1. Navigate to A1 via keyboard chord (zero d1) and enter benchmark table
desktop.key("ctrl+home");
desktop.settle({ quiet_ms: 100, timeout_ms: 500 });

const rows = [
  ["Layer", "Latency (ms)"],
  ["Frontier VLM", "4200"],
  ["Liquid d1.3", "400"],
  ["Local d1-2B", "92"],
  ["Blood PS VM", "0.25"],
];
desktop.type(rows.map((r) => r.join("\t")).join("\n") + "\n");
desktop.settle({ quiet_ms: 250, timeout_ms: 2000 });

// 2. Bold the header row A1:B1 via Name Box chord
desktop.key("ctrl+shift+t");
desktop.settle({ quiet_ms: 100, timeout_ms: 500 });
desktop.type("A1:B1\n");
desktop.settle({ quiet_ms: 100, timeout_ms: 500 });
desktop.key("ctrl+b");
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

// 3. Select the full table A1:B5 via Name Box chord
desktop.key("ctrl+shift+t");
desktop.settle({ quiet_ms: 100, timeout_ms: 500 });
desktop.type("A1:B5\n");
desktop.settle({ quiet_ms: 200, timeout_ms: 800 });

// 4. Use Liquid d1.3 visual grounding to click Calc's Insert Chart icon in the top toolbar
const beforeIds = new Set(desktop.targets().targets.map((t) => t.id.value));
const chartQ = d1.ask([{
  name: "chart",
  kind: "box",
  instructions: "The small colorful vertical bar-chart icon (Insert Chart) in the top standard toolbar, directly to the right of the blue-green landscape image icon.",
}]).chart.box;
if (!chartQ || !chartQ.found || chartQ.conf < 0.50) {
  throw new Error("Insert Chart icon not found: " + JSON.stringify(chartQ));
}
const chartBtn = chartQ;
desktop.click(chartBtn.cx, chartBtn.cy);
desktop.settle({ quiet_ms: 450, timeout_ms: 3500 });

// 5. Find the newly opened Chart Wizard dialog window (on argos or niri) and click Finish via d1.3
let wizard = null as any;
for (let i = 0; i < 15; i++) {
  const ts = desktop.targets().targets;
  wizard = ts.find((t) => !beforeIds.has(t.id.value)) ?? ts.find((t) => /chart/i.test(t.title));
  if (wizard) break;
  desktop.settle({ quiet_ms: 120, timeout_ms: 250 });
}

if (wizard) {
  desktop.use(wizard.id.value);
  desktop.settle({ quiet_ms: 250, timeout_ms: 1500 });
  const finishBtn = d1.box("The 'Finish' button at the bottom of the Chart Wizard dialog.");
  desktop.click(finishBtn.cx, finishBtn.cy);
  // Chart Wizard closes immediately upon clicking Finish, so switch back to Calc before settling
  desktop.use(calcTarget.id.value);
  desktop.settle({ quiet_ms: 500, timeout_ms: 3000 });
} else {
  const finishBtn = d1.box("The 'Finish' button at the bottom of the Chart Wizard dialog.");
  desktop.click(finishBtn.cx, finishBtn.cy);
  desktop.settle({ quiet_ms: 500, timeout_ms: 3000 });
}

// 6. Exit chart edit mode so handles disappear and the native bar chart sits cleanly beside the table
desktop.key("Escape");
desktop.settle({ quiet_ms: 150, timeout_ms: 800 });
desktop.key("Escape");
desktop.settle({ quiet_ms: 150, timeout_ms: 800 });
// Click an empty cell below the table (or jump via Name Box) to commit chart exit cleanly
desktop.key("ctrl+shift+t");
desktop.settle({ quiet_ms: 80, timeout_ms: 400 });
desktop.type("A8\n");
desktop.settle({ quiet_ms: 350, timeout_ms: 2000 });

return { chart_btn: { cx: Math.round(chartBtn.cx), cy: Math.round(chartBtn.cy) }, had_wizard_window: !!wizard, wizard_title: wizard?.title ?? null };
