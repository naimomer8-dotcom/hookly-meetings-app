const test = require("node:test");
const assert = require("node:assert");
const { cleanSegments, merge, similar } = require("../src/lib/transcribe");
const { transcriptText, parseSummary } = require("../src/lib/prompt");
const { detect, fromWindows, fromMac, browserOnMic, MIC, parseCsvLine } = require("../src/lib/detect");
const { format, chunks } = require("../src/lib/telegram");
const { header, toPcm16 } = require("../src/lib/wav");
const { pickModel } = require("../src/lib/summarize");
const { summaryMarkdown } = require("../src/lib/pipeline");

test("whisper output: drops noise and repeated hallucinations", () => {
  const seg = (t, a) => ({ text: t, offsets: { from: a * 1000, to: a * 1000 + 900 } });
  const out = cleanSegments({ transcription: [seg("שלום לכולם", 0), seg("תודה רבה", 1), seg("...", 2), seg("אוקיי", 3), seg("אוקיי", 4), seg("אוקיי", 5), seg("נתחיל", 6)] });
  assert.deepStrictEqual(out.map((s) => s[2]), ["שלום לכולם", "אוקיי", "אוקיי", "נתחיל"]);
});

test("merge: labels tracks, sorts, drops mic echo of the speakers", () => {
  const sys = [[0, 2, "מה המצב עם הקמפיין"], [10, 12, "מעולה תודה"]];
  const mic = [[1, 3, "מה המצב עם הקמפיין"], [5, 7, "הכל עובד"]];
  assert.deepStrictEqual(merge(sys, mic, "ניר"), [[0, 2, "משתתפים", "מה המצב עם הקמפיין"], [5, 7, "ניר", "הכל עובד"], [10, 12, "משתתפים", "מעולה תודה"]]);
  assert.ok(similar("abc", "abc") === 1 && similar("abc", "xyz") === 0);
});

test("transcript text and summary parsing", () => {
  assert.strictEqual(transcriptText([[65, 70, "אני", "היי"]]), "[1:05] אני: היי");
  assert.deepStrictEqual(parseSummary('here: {"title":"x","summary":"y"} done'), { title: "x", summary: "y" });
  assert.strictEqual(parseSummary("no json"), null);
  assert.strictEqual(parseSummary('{"a":1}'), null);
});

test("detection: zoom, meet, teams, nothing", () => {
  assert.deepStrictEqual(fromWindows([{ image: "Zoom.exe", title: "Zoom Workplace" }, { image: "CptHost.exe", title: "N/A" }]), { app: "zoom", topic: null });
  assert.deepStrictEqual(fromWindows([{ image: "chrome.exe", title: "Meet - abc-defg-hij - Google Chrome" }]), { app: "meet", topic: null });
  assert.deepStrictEqual(fromWindows([{ image: "chrome.exe", title: "Meet – שיחת סטטוס שבועית - Google Chrome" }]), { app: "meet", topic: "שיחת סטטוס שבועית" });
  assert.deepStrictEqual(fromWindows([{ image: "ms-teams.exe", title: "Meeting with Dana | Microsoft Teams" }]), { app: "teams", topic: "Dana" });
  assert.strictEqual(fromWindows([{ image: "chrome.exe", title: "Google Meet - Google Chrome" }, { image: "ms-teams.exe", title: "Chat | Microsoft Teams" }]), null);
  assert.deepStrictEqual(parseCsvLine('"a","b, c","d ""q"""'), ["a", "b, c", 'd "q"']);
});

test("detection on a Mac: titles, Teams call, a Meet call that left the screen", () => {
  const mac = (o) => fromMac({ ps: "", assertions: "", titles: [], ...o });
  const webrtc = 'pid 1(Google Chrome): NoIdleSleepAssertion named: "WebRTC has active PeerConnections"';
  assert.strictEqual(mac({ ps: "/x/zoom.us.app/Contents/Frameworks/cpthost.app/Contents/MacOS/CptHost" }).app, "zoom");
  assert.deepStrictEqual(mac({ titles: ["Finder", "Meet - סטטוס שבועי - Google Chrome"] }), { app: "meet", topic: "סטטוס שבועי" });
  assert.strictEqual(mac({ assertions: 'named: "Microsoft Teams Call in progress"' }).app, "teams");
  assert.strictEqual(mac({ assertions: webrtc }), null);
  assert.strictEqual(mac({ assertions: webrtc, current: "meet" }).app, "meet");
  assert.strictEqual(mac({ titles: ["Chat | Microsoft Teams"], current: "meet" }), null);
});

test("a browser using the mic, from the Windows registry", () => {
  const reg = (app, v) => `\r\nHKEY_CURRENT_USER\\x\\microphone\\NonPackaged\\C:#Program Files#${app}\r\n    LastUsedTimeStop    REG_QWORD    ${v}\r\n`;
  assert.ok(browserOnMic(reg("Zoom#Zoom.exe", "0x0") + reg("Google#Chrome#chrome.exe", "0x0")));
  assert.ok(!browserOnMic(reg("Google#Chrome#chrome.exe", "0x1db0a") + reg("Hookly Meetings#Hookly Meetings.exe", "0x0")));
  assert.ok(!browserOnMic(""));
});

test("on Windows: Meet goes on while the browser uses the mic, and ends after", { skip: process.platform !== "win32" }, async () => {
  const { execFileSync } = require("child_process");
  const key = MIC + "\\NonPackaged\\C:#hookly-test#chrome.exe";
  const set = (v) => execFileSync("reg", ["add", key, "/v", "LastUsedTimeStop", "/t", "REG_QWORD", "/d", v, "/f"]);
  try {
    set("0"); assert.deepStrictEqual(await detect("meet"), { app: "meet", topic: null });
    assert.strictEqual(await detect(), null);
    set("133000000000000000"); assert.strictEqual(await detect("meet"), null);
  } finally { execFileSync("reg", ["delete", key, "/f"]); }
});

test("telegram: escapes, formats tasks, splits long text", () => {
  const t = format({ title: "<x>", summary: "s", tasks: [{ what: "לשלוח הצעה", who: "אני", when: "מחר" }] }, { when: "18.12", minutes: 30 });
  assert.match(t, /&lt;x&gt;/); assert.match(t, /☐ לשלוח הצעה \(אני\) · מחר/); assert.match(t, /30 דק׳/);
  const parts = chunks(Array.from({ length: 300 }, (_, i) => "שורה מספר " + i + " ".repeat(20)).join("\n"));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 4096));
});

test("wav header and pcm", () => {
  const h = header(32000);
  assert.strictEqual(h.toString("ascii", 0, 4), "RIFF"); assert.strictEqual(h.readUInt32LE(24), 16000); assert.strictEqual(h.readUInt32LE(40), 32000);
  const b = toPcm16(new Float32Array([0, 1, -1, 2]));
  assert.deepStrictEqual([b.readInt16LE(0), b.readInt16LE(2), b.readInt16LE(4), b.readInt16LE(6)], [0, 32767, -32767, 32767]);
});

test("model pick prefers the provider's main line", () => {
  assert.strictEqual(pickModel("anthropic", ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-4-5"]), "claude-sonnet-5-5");
  assert.strictEqual(pickModel("gemini", ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3-pro"]), "gemini-3-pro");
});

test("summary markdown", () => {
  const md = summaryMarkdown({ title: "T", summary: "S", decisions: ["D"], tasks: [{ what: "W" }] }, { when: "now", minutes: 5 });
  assert.match(md, /^# T/); assert.match(md, /## החלטות\n- D/); assert.match(md, /- \[ \] W/);
});

test("ask: words, archive and context", () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const { words, meetings, context, answer } = require("../src/lib/ask");
  assert.deepStrictEqual(words("מה סיכמנו עם דנה על התקציב?"), ["דנה", "תקציב"]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hm-"));
  const add = (n, date, s, t) => { const d = path.join(root, n); fs.mkdirSync(d); fs.writeFileSync(path.join(d, "meta.json"), JSON.stringify({ started_at: date })); fs.writeFileSync(path.join(d, "summary.json"), JSON.stringify(s)); fs.writeFileSync(path.join(d, "transcript.txt"), t); };
  add("2026-12-01 10-00", "2026-12-01T10:00:00Z", { title: "פגישה עם דנה", summary: "סגרנו תקציב", tasks: [{ what: "לשלוח הצעה", who: "אני" }] }, "[0:10] משתתפים: התקציב הוא 20 אלף");
  add("2026-12-05 10-00", "2026-12-05T10:00:00Z", { title: "צוות", summary: "סטטוס" }, "[0:05] אני: שלום");
  fs.mkdirSync(path.join(root, "not-done"));
  const list = meetings(root);
  assert.deepStrictEqual(list.map((m) => m.date), ["2026-12-05", "2026-12-01"]);
  const c = context(list, "מה עם התקציב?");
  assert.match(c, /## 2026-12-05 · צוות[\s\S]*## 2026-12-01 · פגישה עם דנה/);
  assert.match(c, /משימות: לשלוח הצעה \(אני\)/);
  assert.match(c, /ציטוטים[\s\S]*התקציב הוא 20 אלף/);
  return answer({ root, question: "q", ai: {}, complete: async (_ai, sys, q) => (sys.includes("# הארכיון") && q === "q" ? "ok" : "bad") })
    .then((a) => assert.strictEqual(a, "ok"));
});

test("filing: copy to folder and email html", () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const { copyTo, emailHtml, safeName } = require("../src/lib/file");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hm-")), dest = path.join(dir, "drive");
  fs.writeFileSync(path.join(dir, "summary.md"), "# x"); fs.writeFileSync(path.join(dir, "transcript.txt"), "t");
  const base = copyTo(dest, dir, { title: "פגישה עם דנה: תקציב/2027" }, { date: "2026-12-19T10:00:00Z" }, true);
  assert.strictEqual(base, "2026-12-19 פגישה עם דנה תקציב2027");
  assert.deepStrictEqual(fs.readdirSync(dest).sort(), [base + " - תמליל.txt", base + ".md"].sort());
  assert.match(emailHtml({ title: "a<b", summary: "x\ny" }, { when: "w" }), /dir="rtl"[\s\S]*a&lt;b[\s\S]*x<br>y/);
  assert.strictEqual(safeName(""), "סיכום פגישה");
});

test("archive: list skips skipped, get stays inside the root", () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const { list, get } = require("../src/lib/archive");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hm-"));
  const mk = (n, meta, s) => { fs.mkdirSync(path.join(root, n)); fs.writeFileSync(path.join(root, n, "meta.json"), JSON.stringify(meta)); if (s) fs.writeFileSync(path.join(root, n, "summary.json"), JSON.stringify(s)); };
  mk("a", { status: "done", started_at: "2026-12-01T10:00:00Z", duration_s: 1800 }, { title: "T", tasks: [{ what: "x" }] });
  mk("b", { status: "skipped" });
  mk("c", { status: "failed", error: "e", started_at: "2026-12-02T10:00:00Z" });
  assert.deepStrictEqual(list(root).map((m) => [m.id, m.status, m.minutes, m.open]), [["c", "failed", 0, 0], ["a", "done", 30, 1]]);
  assert.strictEqual(get(root, "a").summary.title, "T");
  assert.strictEqual(get(root, "../../etc"), null);
});

test("privacy: a full run talks only to the user's AI provider and the user's own bot", async (t) => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const { processMeeting, readMeta } = require("../src/lib/pipeline");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hm-"));
  const whisper = path.join(dir, "whisper");
  fs.writeFileSync(whisper, `#!/usr/bin/env node
const seg = (t, i) => ({ text: t, offsets: { from: i * 9000, to: i * 9000 + 900 } });
require("fs").writeFileSync(process.argv[process.argv.indexOf("-of") + 1] + ".json", JSON.stringify({ transcription: ["בוקר טוב", "דיברנו על תקציב", "נמשיך מחר"].map(seg) }));`, { mode: 0o755 });
  const calls = [];
  let aiOk = true;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(String(url));
    if (!String(url).includes("anthropic")) return Response.json({ ok: true, result: {} });
    return aiOk ? Response.json({ content: [{ text: '{"title":"T","summary":"S"}' }] }) : Response.json({}, { status: 500 });
  });
  // hooklyKey: what an old config could still hold
  const cfg = { provider: "anthropic", aiKey: "k", model: "m", tgToken: "TOK", tgChat: { id: 1 }, hooklyKey: "old" };
  const run = () => {
    fs.writeFileSync(path.join(dir, "mic.wav"), "");
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ status: "recorded", started_at: "2026-12-01T10:00:00Z", duration_s: 600 }));
    return processMeeting(dir, { cfg, whisper, model: "x" });
  };
  await run();
  assert.strictEqual(readMeta(dir).status, "done");
  aiOk = false;
  await assert.rejects(run());
  assert.deepStrictEqual([...new Set(calls)].sort(), ["https://api.anthropic.com/v1/messages", "https://api.telegram.org/botTOK/sendMessage"]);
});

test("privacy: no other address appears anywhere in the app's code", () => {
  const fs = require("fs"), path = require("path");
  const src = path.join(__dirname, "..", "src");
  const hosts = new Set();
  for (const f of fs.readdirSync(src, { recursive: true })) if (/\.(js|html)$/.test(f))
    for (const m of fs.readFileSync(path.join(src, f), "utf8").matchAll(/\b(?:https?|wss?):\/\/([^/"'`\s]+)/g)) hosts.add(m[1]);
  assert.deepStrictEqual([...hosts].sort(), ["api.anthropic.com", "api.openai.com", "api.telegram.org", "generativelanguage.googleapis.com", "huggingface.co"]);
});
