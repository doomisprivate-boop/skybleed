// Act 2: Excalidraw Dark Mode twin droplets (Blood crimson + Liquid d1 icy blue)
// Combines Liquid d1.3 visual grounding for tool/color/width selection with
// embedded pure-Blood PsychoScript continuous Path strokes (64-80 pts, 16 ms Chrome pacing).

function dropletPoints(cx: number, cy: number, rx: number, ry: number, steps: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const x = cx + rx * Math.sin(t) * Math.pow(Math.sin(t / 2), 1.3);
    const y = cy - ry * Math.cos(t);
    pts.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  }
  return pts;
}

function highlightPoints(cx: number, cy: number, rx: number, ry: number, steps: number): Pt[] {
  const pts: Pt[] = [];
  const t0 = 1.95;
  const t1 = 2.75;
  for (let i = 0; i <= steps; i++) {
    const t = t0 + (i / steps) * (t1 - t0);
    // Lower-left inner specular arc (negate sin(t) so it sits on the left lobe)
    const x = cx - 0.62 * rx * Math.sin(t) * Math.pow(Math.sin(t / 2), 1.3);
    const y = cy - 0.68 * ry * Math.cos(t) + 8;
    pts.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  }
  return pts;
}

function linePoints(x0: number, y0: number, x1: number, y1: number, steps: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: Math.round((x0 + (x1 - x0) * t) * 10) / 10,
      y: Math.round((y0 + (y1 - y0) * t) * 10) / 10,
    });
  }
  return pts;
}

// Compute canvas safe center clear of left properties panel (x >= 280)
const W = args.width ?? 1920;
const H = args.height ?? 1080;
const safeLeft = Math.max(290, Math.round(W * 0.19));
const cx = Math.round(Math.max(W * 0.53, (safeLeft + W - 80) / 2));
const cy = Math.round(H * 0.43);
const sep = Math.round(Math.min(230, (W - safeLeft) * 0.18));
const rx = Math.round(Math.min(112, sep * 0.50));
const ry = Math.round(rx * 1.28);

// 1. Use Liquid d1.3 to pick the Freehand / Draw tool in the top toolbar
const drawTool = d1.box("The pencil (Draw) freehand tool icon with the small letter P in the top toolbar.");
desktop.click(drawTool.cx, drawTool.cy);
desktop.settle({ quiet_ms: 250, timeout_ms: 1500 });

// 2. Use Liquid d1.3 in ONE pass to locate the red swatch, blue swatch, white/light swatch, and Bold stroke width
const palette = d1.ask([
  { name: "red", kind: "box", instructions: "The red square color swatch under Stroke in the left properties panel." },
  { name: "blue", kind: "box", instructions: "The blue square color swatch under Stroke in the left properties panel." },
  { name: "light", kind: "box", instructions: "The leftmost white or light gray square color swatch under Stroke in the left properties panel." },
  { name: "bold", kind: "box", instructions: "The middle medium-thick Bold line button under Stroke width in the left properties panel." },
]);

// Keep tool locked on Draw after each stroke so we can draw outline + highlight smoothly
desktop.key("q");
desktop.settle({ quiet_ms: 80, timeout_ms: 400 });

// 3. Select crimson stroke + Bold width and draw the Blood droplet (72 pts + 18 pt inner highlight)
desktop.click(palette.red.box.cx, palette.red.box.cy);
desktop.click(palette.bold.box.cx, palette.bold.box.cy);
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

const leftX = cx - sep;
desktop.path(dropletPoints(leftX, cy, rx, ry, 72));
desktop.settle({ quiet_ms: 100, timeout_ms: 600 });
desktop.path(highlightPoints(leftX, cy, rx, ry, 18));
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

// 4. Switch to icy blue stroke (grounded by d1.3) and draw the Liquid d1 droplet beside it
desktop.click(palette.blue.box.cx, palette.blue.box.cy);
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

const rightX = cx + sep;
desktop.path(dropletPoints(rightX, cy, rx, ry, 72));
desktop.settle({ quiet_ms: 100, timeout_ms: 600 });
desktop.path(highlightPoints(rightX, cy, rx, ry, 18));
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

// 5. Switch to light/white stroke and draw clean "+" between the twin droplets
desktop.click(palette.light.box.cx, palette.light.box.cy);
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

const plusR = Math.round(rx * 0.27);
const plusY = cy + Math.round(ry * 0.16);
desktop.path(linePoints(cx - plusR, plusY, cx + plusR, plusY, 10));
desktop.settle({ quiet_ms: 80, timeout_ms: 400 });
desktop.path(linePoints(cx, plusY - plusR, cx, plusY + plusR, 10));
desktop.settle({ quiet_ms: 120, timeout_ms: 600 });

// Unlock tool lock so Text tool switches cleanly
desktop.key("q");
desktop.settle({ quiet_ms: 80, timeout_ms: 400 });

// 6. Add crisp labels underneath: "Blood", "Liquid d1", and "= skybleed"
function placeLabel(x: number, y: number, text: string, colorBox: { cx: number; cy: number }) {
  desktop.key("8"); // Excalidraw Text tool shortcut
  desktop.settle({ quiet_ms: 100, timeout_ms: 500 });
  desktop.click(colorBox.cx, colorBox.cy);
  desktop.settle({ quiet_ms: 80, timeout_ms: 400 });
  desktop.click(x, y);
  desktop.settle({ quiet_ms: 120, timeout_ms: 600 });
  desktop.type(text);
  desktop.settle({ quiet_ms: 120, timeout_ms: 600 });
  desktop.key("Escape");
  desktop.settle({ quiet_ms: 120, timeout_ms: 600 });
}

const labelY = cy + ry + 32;
placeLabel(leftX - 24, labelY, "Blood", palette.red.box);
placeLabel(rightX - 42, labelY, "Liquid d1", palette.blue.box);
placeLabel(cx - 52, labelY + 62, "= skybleed", palette.light.box);

// Deselect everything cleanly (avoid bottom-right ? Help button!)
desktop.key("Escape");
desktop.key("v");
desktop.click(W - 100, 140);
desktop.settle({ quiet_ms: 350, timeout_ms: 2000 });

return { cx, cy, leftX, rightX, rx, ry };
