// Is a meeting on right now? Zoom runs CptHost while in a call; Meet and Teams show in window titles.
const { execFile } = require("child_process");

const sh = (bin, args) => new Promise((res) => execFile(bin, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (e, out) => res(e ? "" : String(out))));

function parseCsvLine(line) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === "," && !q) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}

const MEET_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

// [{image, title}] → {app, topic} | null
function fromWindows(rows) {
  if (rows.some((r) => /^cpthost(\.exe)?$/i.test(r.image))) {
    const t = rows.find((r) => /^zoom/i.test(r.image) && r.title && !/^(zoom( workplace| meeting)?|n\/a)$/i.test(r.title.trim()));
    return { app: "zoom", topic: t ? t.title.trim() : null };
  }
  for (const r of rows) {
    const m = r.title && r.title.match(/^Meet\s*[-–]\s*(.+?)(?:\s*[-–]\s*(?:Google Chrome|Microsoft Edge|Brave|Arc|Opera).*)?$/);
    if (m) { const topic = m[1].trim(); return { app: "meet", topic: MEET_CODE.test(topic) ? null : topic }; }
  }
  for (const r of rows) {
    const m = r.title && r.title.match(/^(.+?)\s*\|\s*Microsoft Teams/);
    if (m && /(meeting|call|פגישה|שיחה)/i.test(r.title)) return { app: "teams", topic: m[1].replace(/^(Meeting|פגישה)\s*(with|עם)?\s*/i, "").trim() || null };
  }
  return null;
}

async function detect() {
  if (process.platform === "win32") {
    const out = await sh("tasklist", ["/v", "/fo", "csv", "/nh"]);
    const rows = out.split(/\r?\n/).filter(Boolean).map(parseCsvLine).map((c) => ({ image: c[0] || "", title: c[8] || "" }));
    return fromWindows(rows);
  }
  if (process.platform === "darwin") {
    const out = await sh("ps", ["-A", "-o", "comm="]);
    return /CptHost/.test(out) ? { app: "zoom", topic: null } : null;
  }
  return null;
}

module.exports = { detect, fromWindows, parseCsvLine };
