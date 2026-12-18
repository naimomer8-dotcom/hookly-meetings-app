// After a meeting: transcribe both tracks here, summarize with the client's own model, send to their bot,
// and hand Hookly the finished summary. Each recording folder keeps its state in meta.json, so a computer
// that shut down mid-way picks up where it stopped.
const fs = require("fs");
const path = require("path");
const { transcribe, merge } = require("./transcribe");
const { ROLE, transcriptText } = require("./prompt");
const { summarize } = require("./summarize");
const telegram = require("./telegram");
const hookly = require("./hookly");
const file = require("./file");

const readMeta = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")); } catch { return null; } };
const writeMeta = (dir, m) => fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(m, null, 2));

function summaryMarkdown(s, meta) {
  const list = (t, a) => (a && a.length ? `\n## ${t}\n` + a.map((x) => `- ${x}`).join("\n") + "\n" : "");
  const tasks = (s.tasks || []).map((t) => `- [ ] ${t.what}${t.who ? ` (${t.who})` : ""}${t.when ? ` · ${t.when}` : ""}`);
  return `# ${s.title || "סיכום פגישה"}\n\n${meta.when}${meta.minutes ? ` · ${meta.minutes} דק׳` : ""}\n\n${s.summary || ""}\n`
    + list("נקודות", s.points) + list("החלטות", s.decisions) + (tasks.length ? `\n## משימות\n${tasks.join("\n")}\n` : "")
    + list("הזדמנויות", s.opportunities) + (s.followup ? `\n## הודעת המשך\n${s.followup}\n` : "");
}

async function processMeeting(dir, { cfg, whisper, model, notify = () => {} }) {
  const meta = readMeta(dir);
  if (!meta) return;
  const minutes = Math.round((meta.duration_s || 0) / 60);
  const when = new Date(meta.started_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
  meta.status = "processing"; writeMeta(dir, meta);
  try {
    const wav = (n) => path.join(dir, n + ".wav");
    const sys = fs.existsSync(wav("sys")) ? await transcribe({ bin: whisper, model, wav: wav("sys") }) : [];
    const mic = fs.existsSync(wav("mic")) ? await transcribe({ bin: whisper, model, wav: wav("mic") }) : [];
    const lines = merge(sys, mic, cfg.me || "אני");
    if (lines.length < 3) throw new Error("לא נקלט דיבור בהקלטה");
    const text = transcriptText(lines);
    fs.writeFileSync(path.join(dir, "transcript.txt"), text);

    let instructions = ROLE;
    if (cfg.hooklyKey) instructions = (await hookly.check(cfg.hooklyKey).catch(() => null))?.instructions || ROLE;
    const s = await summarize({ provider: cfg.provider, key: cfg.aiKey, model: cfg.model }, instructions, text);
    fs.writeFileSync(path.join(dir, "summary.md"), summaryMarkdown(s, { when, minutes }));
    fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(s, null, 2));

    if (cfg.tgToken && cfg.tgChat) await telegram.send(cfg.tgToken, cfg.tgChat.id, telegram.format(s, { when, minutes }));
    // filing: a failure here doesn't lose the summary (it's already in Telegram and in the folder)
    const filed = [];
    if (cfg.mailUser && cfg.mailPass) await file.email(cfg, s, { when, minutes }, path.join(dir, "transcript.txt")).then(() => filed.push("mail"), (e) => notify("שליחת המייל נכשלה", String(e.message || e)));
    if (cfg.driveDir) { try { file.copyTo(cfg.driveDir, dir, s, { date: meta.started_at }, cfg.fileTranscript); filed.push("folder"); } catch (e) { notify("השמירה לתיקייה נכשלה", String(e.message || e)); } }
    meta.filed = filed;
    if (cfg.hooklyKey) await hookly.done(cfg.hooklyKey, { run_id: meta.run_id, app: meta.app, started_at: meta.started_at, duration_s: meta.duration_s, summary: s, model: cfg.model }).catch(() => null);
    if (!cfg.keepAudio) for (const n of ["mic", "sys"]) fs.rmSync(wav(n), { force: true });
    Object.assign(meta, { status: "done", title: s.title, error: null }); writeMeta(dir, meta);
    notify(s.title || "הסיכום מוכן", "נשלח לטלגרם");
    return s;
  } catch (e) {
    const msg = String(e.message || e);
    Object.assign(meta, { status: "failed", error: msg }); writeMeta(dir, meta);
    if (cfg.tgToken && cfg.tgChat) await telegram.send(cfg.tgToken, cfg.tgChat.id, `⚠️ הסיכום של הפגישה מ-${telegram.esc(when)} נכשל: ${telegram.esc(msg)}\nההקלטה נשמרה. אפשר לנסות שוב מהתפריט של Hookly Meetings.`).catch(() => null);
    if (cfg.hooklyKey) await hookly.done(cfg.hooklyKey, { run_id: meta.run_id, app: meta.app, started_at: meta.started_at, duration_s: meta.duration_s, error: msg, model: cfg.model }).catch(() => null);
    notify("הסיכום נכשל", msg);
    throw e;
  }
}

// Folders whose processing never finished (status recorded/processing), oldest first; with retryFailed also failed ones.
function pending(root, retryFailed = false) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).map((n) => path.join(root, n)).filter((d) => {
    const m = readMeta(d);
    return m && (m.status === "recorded" || m.status === "processing" || (retryFailed && m.status === "failed"));
  }).sort();
}

module.exports = { processMeeting, pending, readMeta, writeMeta, summaryMarkdown };
