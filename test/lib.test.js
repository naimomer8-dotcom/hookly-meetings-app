const test = require("node:test");
const assert = require("node:assert");
const { cleanSegments, merge, similar } = require("../src/lib/transcribe");
const { transcriptText, parseSummary } = require("../src/lib/prompt");
const { fromWindows, parseCsvLine } = require("../src/lib/detect");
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
