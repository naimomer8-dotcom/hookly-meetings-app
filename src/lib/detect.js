// Is a meeting on right now? Zoom runs CptHost while in a call; Meet and Teams show in window titles.
// On a Mac, Teams and Chromium browsers also hold a named power assertion during a call (pmset lists them).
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

// A window title shows only the active tab, so a running Meet recording goes on for as long as a browser uses the mic.
// Windows keeps that in the registry: LastUsedTimeStop is 0 while an app is using it.
const MIC = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
const BROWSER = /(chrome|msedge|brave|vivaldi|opera|firefox|arc)\.exe$|TheBrowserCompany\.Arc/i;
function browserOnMic(reg) {
  let key = "";
  for (const line of reg.split(/\r?\n/)) {
    if (/^HKEY/.test(line)) key = line.trim();
    else if (/LastUsedTimeStop\s+REG_QWORD\s+0x0\s*$/.test(line) && BROWSER.test(key)) return true;
  }
  return false;
}
const micRegistry = () => sh("reg", ["query", MIC, "/s", "/v", "LastUsedTimeStop"]);

// A Mac lists only the windows on screen, so a running Meet recording goes on for as long as the browser's call does.
function fromMac({ ps, assertions, titles, current }) {
  const found = fromWindows([...(/CptHost/.test(ps) ? [{ image: "CptHost", title: "" }] : []), ...titles.map((title) => ({ image: "", title }))]);
  if (found) return found;
  if (/Microsoft Teams Call in progress/i.test(assertions)) return { app: "teams", topic: null };
  if (current === "meet" && /WebRTC has active PeerConnections/.test(assertions)) return { app: "meet", topic: null };
  return null;
}

// Window names need the Screen Recording permission: without it macOS would ask again on every check.
async function macTitles() {
  const { desktopCapturer, systemPreferences } = require("electron");
  if (systemPreferences.getMediaAccessStatus("screen") !== "granted") return [];
  return (await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])).map((s) => s.name);
}

// current: the app being recorded now, if any
async function detect(current) {
  if (process.platform === "win32") {
    const out = await sh("tasklist", ["/v", "/fo", "csv", "/nh"]);
    const rows = out.split(/\r?\n/).filter(Boolean).map(parseCsvLine).map((c) => ({ image: c[0] || "", title: c[8] || "" }));
    return fromWindows(rows) || (current === "meet" && browserOnMic(await micRegistry()) ? { app: "meet", topic: null } : null);
  }
  if (process.platform === "darwin") {
    const [ps, assertions, titles] = await Promise.all([sh("ps", ["-A", "-o", "comm="]), sh("pmset", ["-g", "assertions"]), macTitles()]);
    return fromMac({ ps, assertions, titles, current });
  }
  return null;
}

module.exports = { detect, fromWindows, fromMac, browserOnMic, micRegistry, MIC, parseCsvLine };
