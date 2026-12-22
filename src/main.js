// Hookly Meetings: a tray app. It notices a Zoom / Meet / Teams call, records the mic and the computer's sound,
// then transcribes, summarizes and sends the summary to the user's own Telegram bot.
const { dialog, app, BrowserWindow, systemPreferences, Tray, Menu, ipcMain, session, desktopCapturer, Notification, shell, nativeImage, powerSaveBlocker } = require("electron");
const fs = require("fs");
const path = require("path");
const config = require("./lib/config");
const setup = require("./lib/setup");
const wav = require("./lib/wav");
const { detect } = require("./lib/detect");
const { PROVIDERS, pickModel, complete } = require("./lib/summarize");
const ask = require("./lib/ask");
const telegram = require("./lib/telegram");
const pipeline = require("./lib/pipeline");
const file = require("./lib/file");
const archive = require("./lib/archive");

if (!app.requestSingleInstanceLock()) app.quit();

let cfg, tray, settingsWin, recWin, dashWin;
let rec = null;            // { dir, started, app, topic, auto, writers, sysOk, blocker }
let queue = Promise.resolve(), busy = 0, downloading = null;
let seen = 0, missed = 0;  // detection debounce

const ui = (f) => path.join(__dirname, "ui", f);
const notify = (title, body) => { if (Notification.isSupported()) new Notification({ title, body, silent: true }).show(); };
const ready = () => cfg.aiKey && cfg.model && cfg.tgToken && cfg.tgChat;

// ---------- recording ----------
function stamp(d) { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`; }

async function startRecording(appName, topic, auto) {
  if (rec) return;
  const started = new Date();
  const dir = path.join(cfg.folder, stamp(started) + (topic ? " " + topic.replace(/[\\/:*?"<>|]/g, "").slice(0, 40) : ""));
  fs.mkdirSync(dir, { recursive: true });
  rec = { dir, started, app: appName, topic, auto, writers: { mic: wav.writer(path.join(dir, "mic.wav")) }, sysOk: false,
    blocker: powerSaveBlocker.start("prevent-app-suspension") };
  pipeline.writeMeta(dir, { status: "recording", app: appName, topic, started_at: started.toISOString() });
  recWin.webContents.send("rec:cmd", "start");
  refreshTray();
}

function stopRecording() {
  if (!rec) return;
  recWin.webContents.send("rec:cmd", "stop");
}

ipcMain.on("rec:started", (_e, { sys }) => {
  if (!rec) return;
  rec.sysOk = sys;
  if (sys) rec.writers.sys = wav.writer(path.join(rec.dir, "sys.wav"));
  if (!sys) notify("מקליט רק את המיקרופון", "לא הצלחתי לתפוס את הסאונד של המחשב" + (process.platform === "darwin" ? ". בדוק את ההרשאות בהגדרות" : ""));
});
ipcMain.on("rec:chunk", (_e, track, buf) => { if (rec && rec.writers[track]) rec.writers[track].write(new Float32Array(buf)); });
ipcMain.on("rec:error", (_e, msg) => { notify("ההקלטה לא התחילה", msg); if (rec) finish(true); });
ipcMain.on("rec:stopped", () => finish(false));

function finish(failed) {
  const r = rec; rec = null; seen = missed = 0;
  powerSaveBlocker.stop(r.blocker);
  let secs = 0;
  for (const w of Object.values(r.writers)) secs = Math.max(secs, w.close());
  refreshTray();
  const m = pipeline.readMeta(r.dir) || {};
  if (failed || secs < 60) {  // nothing worth summarizing
    for (const n of ["mic.wav", "sys.wav"]) fs.rmSync(path.join(r.dir, n), { force: true });
    pipeline.writeMeta(r.dir, { ...m, status: "skipped", duration_s: Math.round(secs) });
    return;
  }
  pipeline.writeMeta(r.dir, { ...m, status: "recorded", duration_s: Math.round(secs) });
  enqueue(r.dir);
}

// ---------- processing ----------
async function ensureModel() {
  if (setup.modelReady()) return;
  if (!downloading) downloading = setup.downloadModel((p) => settingsWin?.webContents.send("model:progress", p)).finally(() => { downloading = null; });
  await downloading;
}

function enqueue(dir) {
  busy++; refreshTray();
  queue = queue.then(async () => {
    const whisper = setup.whisperBin();
    if (!whisper) throw new Error("מנוע התמלול לא מותקן");
    await ensureModel();
    await pipeline.processMeeting(dir, { cfg, whisper, model: setup.modelPath(), notify });
  }).catch(() => null).finally(() => { busy--; refreshTray(); });
}

// ---------- detection ----------
async function tick() {
  if (!cfg.auto || !ready()) return;
  const found = await detect(rec?.app).catch(() => null);
  if (found) {
    missed = 0;
    if (!rec && ++seen >= 2) startRecording(found.app, found.topic, true);
  } else if (rec && rec.auto) {
    if (++missed >= 3) stopRecording();
  } else seen = 0;
}

// ---------- the user's bot: "ask your meetings" ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pollOffset = 0;
async function pollBot() {
  for (;;) {
    // paused while settings are open, so pairing still sees the user's first message
    if (!cfg.tgToken || !cfg.tgChat || !cfg.aiKey || !cfg.model || settingsWin) { await sleep(5000); continue; }
    let ups;
    try { ups = await telegram.call(cfg.tgToken, "getUpdates", { offset: pollOffset, timeout: 50, allowed_updates: ["message"] }); }
    catch { await sleep(15000); continue; }
    for (const u of ups) {
      pollOffset = u.update_id + 1;
      const m = u.message;
      if (!m || !m.text || String(m.chat.id) !== String(cfg.tgChat.id)) continue;  // only the paired owner
      askBot(m.text.trim()).catch(() => null);
    }
  }
}

async function askBot(text) {
  const token = cfg.tgToken, chat = cfg.tgChat.id;
  if (/^\/(start|help)/.test(text)) return telegram.send(token, chat, telegram.esc(ask.HELP));
  telegram.call(token, "sendChatAction", { chat_id: chat, action: "typing" }).catch(() => null);
  try {
    const a = await ask.answer({ root: cfg.folder, question: text, complete, ai: { provider: cfg.provider, key: cfg.aiKey, model: cfg.model } });
    await telegram.send(token, chat, telegram.esc(a));
  } catch (e) { await telegram.send(token, chat, "לא הצלחתי לענות: " + telegram.esc(e.message)); }
}

// ---------- tray & windows ----------
function refreshTray() {
  if (!tray) return;
  tray.setImage(nativeImage.createFromPath(ui(rec ? "tray-rec.png" : "tray.png")).resize({ width: 16, height: 16 }));
  const status = rec ? `🔴 מקליט${rec.topic ? ": " + rec.topic : ""}` : busy ? "⏳ מכין סיכום..." : ready() ? "מוכן" : "צריך להשלים הגדרות";
  tray.setToolTip("Hookly Meetings · " + status);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: status, enabled: false },
    { type: "separator" },
    rec ? { label: "עצור הקלטה וסכם", click: stopRecording } : { label: "התחל להקליט עכשיו", enabled: !!ready(), click: () => startRecording("manual", null, false) },
    { label: "הקלטה אוטומטית בפגישות", type: "checkbox", checked: !!cfg.auto, click: (i) => { cfg.auto = i.checked; config.save(cfg); } },
    { label: "נסה שוב סיכומים שנכשלו", click: () => pipeline.pending(cfg.folder, true).forEach(enqueue) },
    { label: "הפגישות שלי", click: openDashboard },
    { label: "פתח את תיקיית הסיכומים", click: () => { fs.mkdirSync(cfg.folder, { recursive: true }); shell.openPath(cfg.folder); } },
    { label: "הגדרות", click: openSettings },
    { type: "separator" },
    { label: "יציאה", click: () => { if (rec) stopRecording(); setTimeout(() => app.exit(0), rec ? 1500 : 0); } },
  ]));
}

function openDashboard() {
  if (process.platform === "darwin") app.focus({ steal: true });  // no dock icon: windows would open behind other apps
  if (dashWin) return dashWin.focus();
  dashWin = new BrowserWindow({ width: 1100, height: 760, title: "הפגישות שלי", autoHideMenuBar: true, backgroundColor: "#14110f",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true } });
  dashWin.loadFile(ui("dashboard.html"));
  dashWin.on("closed", () => { dashWin = null; });
}

function openSettings() {
  if (process.platform === "darwin") app.focus({ steal: true });
  if (settingsWin) return settingsWin.focus();
  settingsWin = new BrowserWindow({ width: 620, height: 820, title: "Hookly Meetings", autoHideMenuBar: true, backgroundColor: "#14110f",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true } });
  settingsWin.loadFile(ui("settings.html"));
  if (process.env.HOOKLY_DEBUG) settingsWin.webContents.on("console-message", (e) => console.log("[settings]", e.message));
  settingsWin.on("closed", () => { settingsWin = null; });
}

// ---------- settings IPC ----------
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return { error: String(e.message || e) }; } };
ipcMain.handle("cfg:get", () => cfg);
ipcMain.handle("cfg:save", (_e, c) => {
  cfg = { ...cfg, ...c }; config.save(cfg); refreshTray();
  const missing = [];
  if (!cfg.aiKey || !cfg.model) missing.push("מפתח ומודל AI");
  if (!cfg.tgToken || !cfg.tgChat) missing.push("בוט טלגרם");
  if (!setup.modelReady()) missing.push("מודל העברית");
  return { missing };
});
ipcMain.handle("ai:models", safe(async (_e, provider, key) => {
  const models = await PROVIDERS[provider].models(key);
  if (!models.length) throw new Error("לא נמצאו מודלים למפתח הזה");
  return { models, pick: pickModel(provider, models) };
}));
ipcMain.handle("tg:pair", safe((_e, token) => telegram.findChat(token)));
ipcMain.handle("tg:test", safe(async (_e, token, chat) => { await telegram.send(token, chat, "✅ Hookly Meetings מחובר. כאן יגיעו סיכומי הפגישות שלך."); return {}; }));
ipcMain.handle("mac:mic", () => systemPreferences.askForMediaAccess("microphone"));
ipcMain.handle("mac:privacy", (_e, pane) => shell.openExternal("x-apple.systempreferences:com.apple.preference.security?" + (pane === "mic" ? "Privacy_Microphone" : "Privacy_ScreenCapture")));
ipcMain.handle("mac:restart", () => { app.relaunch(); app.exit(0); });
ipcMain.handle("model:status", () => ({ whisper: !!setup.whisperBin(), model: setup.modelReady(), downloading: !!downloading }));
ipcMain.handle("model:download", safe(async () => { await ensureModel(); return {}; }));
ipcMain.handle("meetings:list", () => archive.list(cfg.folder));
ipcMain.handle("meetings:get", (_e, id) => archive.get(cfg.folder, id));
ipcMain.handle("meetings:ask", safe(async (_e, q) => ({ answer: await ask.answer({ root: cfg.folder, question: String(q), complete, ai: { provider: cfg.provider, key: cfg.aiKey, model: cfg.model } }) })));
ipcMain.handle("meetings:retry", (_e, id) => { const m = archive.get(cfg.folder, id); if (m && m.meta.status === "failed") enqueue(m.dir); });
ipcMain.handle("meetings:open", (_e, id) => { const m = archive.get(cfg.folder, id); if (m) shell.openPath(m.dir); });
ipcMain.handle("folder:pick", async () => {
  const r = await dialog.showOpenDialog(settingsWin, { title: "תיקייה לסיכומים (למשל בתוך Google Drive)", properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("mail:test", safe(async (_e, c) => {
  await file.email({ ...cfg, ...c }, { title: "בדיקה מ-Hookly Meetings", summary: "אם המייל הזה הגיע, סיכומי הפגישות יגיעו לכאן." }, { when: new Date().toLocaleString("he-IL") });
  return {};
}));
ipcMain.handle("folder:open", () => { fs.mkdirSync(cfg.folder, { recursive: true }); shell.openPath(cfg.folder); });

// ---------- start ----------
app.whenReady().then(() => {
  cfg = config.load();
  app.setLoginItemSettings({ openAtLogin: true });
  if (process.platform === "darwin") app.dock?.hide();

  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "media" || perm === "display-capture"));
  // the computer's sound, without a picker: Windows loopback audio
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) =>
    desktopCapturer.getSources({ types: ["screen"] }).then((s) => cb({ video: s[0], audio: "loopback" })).catch(() => cb({})));

  recWin = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  recWin.loadFile(ui("recorder.html"));

  tray = new Tray(nativeImage.createFromPath(ui("tray.png")).resize({ width: 16, height: 16 }));
  tray.on("double-click", openDashboard);
  refreshTray();
  if (process.env.HOOKLY_OPEN === "dashboard") openDashboard();
  else if (!ready() || !setup.modelReady()) openSettings();
  if (setup.whisperBin() && !setup.modelReady()) ensureModel().catch(() => null);

  pipeline.pending(cfg.folder).forEach(enqueue);
  setInterval(tick, 10_000);
  pollBot();
});

const reopen = () => (ready() ? openDashboard() : openSettings());
app.on("second-instance", reopen);
app.on("activate", () => cfg && reopen());  // Mac: opened again from Applications
app.on("window-all-closed", (e) => e.preventDefault?.());
